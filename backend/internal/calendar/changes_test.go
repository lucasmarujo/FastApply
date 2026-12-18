package calendar_test

import (
	"net/http"
	"reflect"
	"slices"
	"testing"
	"time"
)

func TestReschedulingChangesOnlyItsEvent(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	tacto := maria.apply("Tacto", "Dev")
	moved := maria.schedule(tacto, "Entrevista técnica", minute(72*time.Hour), 60, saoPaulo)
	maria.schedule(tacto, "Conversa com RH", minute(96*time.Hour), 30, saoPaulo)
	maria.connect("ana")
	api.sync(t)
	untouched := api.event(t, "ana", "Conversa com RH · Tacto")

	later := minute(120 * time.Hour)
	moved = maria.reschedule(moved, "Entrevista final", later, 45, saoPaulo)
	api.sync(t)
	event := api.event(t, "ana", "Entrevista final · Tacto")
	if event.Start != later.In(mustZone(saoPaulo)).Format(time.RFC3339) || event.End != later.Add(45*time.Minute).In(mustZone(saoPaulo)).Format(time.RFC3339) {
		t.Errorf("the rescheduled event starts %s", event.Start)
	}
	if other := api.event(t, "ana", "Conversa com RH · Tacto"); !reflect.DeepEqual(other, untouched) {
		t.Errorf("the other event changed from %+v to %+v", untouched, other)
	}

	// Moved to the past, and after an hour of Google failing: the change goes now, without waiting.
	api.exec(t, "UPDATE google_connection SET failures = 6, retry_at = now() + interval '1 hour'")
	past := minute(-30 * 24 * time.Hour)
	maria.reschedule(moved, "Entrevista final", past, 45, saoPaulo)
	api.sync(t)
	if event := api.event(t, "ana", "Entrevista final · Tacto"); event.Start != past.In(mustZone(saoPaulo)).Format(time.RFC3339) {
		t.Errorf("the event moved to the past starts %s", event.Start)
	}
	if len(api.google.Events("ana")) != 2 || api.google.Loud() != 0 {
		t.Errorf("Google has %d events and %d loud writes", len(api.google.Events("ana")), api.google.Loud())
	}
}

func TestCancellingRemovesTheEventAndUndoingBringsItBack(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	tacto := maria.apply("Tacto", "Dev")
	item := maria.schedule(tacto, "Entrevista técnica", minute(72*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	for range 3 {
		item = maria.cancel(item, true)
		api.sync(t)
		if events := api.google.Events("ana"); len(events) != 0 {
			t.Fatalf("after cancelling Google has %v", events)
		}
		item = maria.cancel(item, false)
		api.sync(t)
		api.event(t, "ana", "Entrevista técnica · Tacto")
	}

	// Cancelled before it was ever sent: nothing reaches Google.
	never := maria.schedule(tacto, "Conversa cancelada", minute(80*time.Hour), 60, saoPaulo)
	maria.cancel(never, true)
	api.sync(t)

	// Google deletes the event, the answer is lost, and the person undoes it before the retry.
	api.google.LoseNextAnswer("delete the event", http.StatusServiceUnavailable)
	item = maria.cancel(item, true)
	api.sync(t)
	if events := api.google.Events("ana"); len(events) != 0 {
		t.Fatalf("the lost delete left %v", events)
	}
	maria.cancel(item, false)
	api.sync(t)
	api.event(t, "ana", "Entrevista técnica · Tacto")
	if events := api.google.Events("ana"); len(events) != 1 {
		t.Errorf("Google has %v", events)
	}
}

func TestChangingTheReminderUpdatesOnlyEventsThatHaveNotEnded(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	tacto := maria.apply("Tacto", "Dev")
	maria.schedule(tacto, "Entrevista técnica", minute(72*time.Hour), 60, saoPaulo)
	ended := maria.schedule(tacto, "Conversa que já foi", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)
	api.exec(t, "UPDATE interview SET starts_at = now() - interval '3 hours' WHERE id = $1", ended.ID)
	calls := api.google.Calls()

	if state := maria.adjust(map[string]any{"lembrete": 60}); state.Reminder != 60 || state.Pending != 1 {
		t.Errorf("after the change the connection is %+v", state)
	}
	api.sync(t)
	if event := api.event(t, "ana", "Entrevista técnica · Tacto"); !slices.Equal(event.Reminders, []int{60}) {
		t.Errorf("the future event reminds %v", event.Reminders)
	}
	if event := api.event(t, "ana", "Conversa que já foi · Tacto"); !slices.Equal(event.Reminders, []int{30}) {
		t.Errorf("the ended event reminds %v", event.Reminders)
	}
	// Reading and replacing the one event that has not ended.
	if extra := api.google.Calls() - calls; extra != 2 {
		t.Errorf("changing the reminder made %d calls", extra)
	}
}

func TestAReminderThatWouldHavePassedUsesTheLongestThatFits(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	tacto := maria.apply("Tacto", "Dev")
	soon := maria.schedule(tacto, "Daqui a 20 minutos", minute(21*time.Minute), 30, saoPaulo)
	maria.schedule(tacto, "Daqui a 50 minutos", minute(51*time.Minute), 30, saoPaulo)
	maria.connect("ana")
	api.sync(t)
	if event := api.event(t, "ana", "Daqui a 20 minutos · Tacto"); !slices.Equal(event.Reminders, []int{10}) {
		t.Errorf("20 minutes ahead with 30 chosen reminds %v", event.Reminders)
	}

	maria.adjust(map[string]any{"lembrete": 60})
	api.sync(t)
	if event := api.event(t, "ana", "Daqui a 50 minutos · Tacto"); !slices.Equal(event.Reminders, []int{30}) {
		t.Errorf("50 minutes ahead with 60 chosen reminds %v", event.Reminders)
	}

	maria.reschedule(soon, "Daqui a 20 minutos", minute(24*time.Hour), 30, saoPaulo)
	api.sync(t)
	if event := api.event(t, "ana", "Daqui a 20 minutos · Tacto"); !slices.Equal(event.Reminders, []int{60}) {
		t.Errorf("moved to tomorrow it reminds %v", event.Reminders)
	}
}

func TestEditsMadeInGoogleStayWhileNothingChangesHere(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	tacto := maria.apply("Tacto", "Dev")
	maria.schedule(tacto, "Entrevista técnica", minute(72*time.Hour), 60, saoPaulo)
	maria.schedule(tacto, "Conversa com RH", minute(96*time.Hour), 30, saoPaulo)
	maria.connect("ana")
	api.sync(t)
	edited := api.event(t, "ana", "Entrevista técnica · Tacto")
	deleted := api.event(t, "ana", "Conversa com RH · Tacto")
	api.google.EditEventAsPerson("ana", edited.ID, map[string]any{"summary": "Minha anotação"})
	api.google.DeleteEventAsPerson("ana", deleted.ID)

	maria.adjust(map[string]any{"lembrete": 30}) // the same reminder: nothing to change
	api.sync(t)
	maria.connect("ana")
	api.sync(t)
	if events := api.google.Events("ana"); len(events) != 1 || events[0].Summary != "Minha anotação" {
		t.Errorf("Google has %+v", events)
	}
}

func TestAChangeHereRestoresTheEventInGoogle(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	tacto := maria.apply("Tacto", "Dev")
	reshaped := maria.schedule(tacto, "Reformatada", minute(72*time.Hour), 60, saoPaulo)
	recent := maria.schedule(tacto, "Apagada agora", minute(96*time.Hour), 30, saoPaulo)
	old := maria.schedule(tacto, "Apagada há meses", minute(120*time.Hour), 30, saoPaulo)
	maria.connect("ana")
	api.sync(t)
	shaped := api.event(t, "ana", "Reformatada · Tacto")
	api.google.EditEventAsPerson("ana", shaped.ID, map[string]any{
		"start":      map[string]any{"date": "2030-01-01"},
		"end":        map[string]any{"date": "2030-01-02"},
		"recurrence": []any{"RRULE:FREQ=WEEKLY"},
		"colorId":    "5",
		"attendees":  []any{map[string]any{"email": "amigo@exemplo.test"}},
	})
	api.google.DeleteEventAsPerson("ana", api.event(t, "ana", "Apagada agora · Tacto").ID)
	api.google.ForgetEvent("ana", api.event(t, "ana", "Apagada há meses · Tacto").ID)

	start := minute(150 * time.Hour)
	maria.reschedule(reshaped, "Reformatada", start, 60, saoPaulo)
	maria.reschedule(recent, "Apagada agora", minute(97*time.Hour), 30, saoPaulo)
	maria.reschedule(old, "Apagada há meses", minute(121*time.Hour), 30, saoPaulo)
	api.sync(t)

	event := api.event(t, "ana", "Reformatada · Tacto")
	if event.Start != start.In(mustZone(saoPaulo)).Format(time.RFC3339) || event.Recurrence != 0 {
		t.Errorf("the reshaped event is %+v", event)
	}
	if event.Color != "5" || event.Attendees != 1 || api.google.Loud() != 0 {
		t.Errorf("the person's color and guest were lost, or someone was emailed: %+v", event)
	}
	api.event(t, "ana", "Apagada agora · Tacto")
	api.event(t, "ana", "Apagada há meses · Tacto")
	if events := api.google.Events("ana"); len(events) != 3 {
		t.Errorf("Google has %d events", len(events))
	}
	// Nothing left to do: the next round calls nothing.
	calls := api.google.Calls()
	api.sync(t)
	if api.google.Calls() != calls {
		t.Error("the restored events were sent again")
	}
}

func mustZone(name string) *time.Location {
	zone, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return zone
}
