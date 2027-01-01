package calendar_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"
)

type period struct {
	StartsAt int64 `json:"inicio"`
	EndsAt   int64 `json:"fim"`
}

type divergence struct {
	InterviewID string  `json:"entrevistaId"`
	Kind        string  `json:"tipo"`
	FastApply   period  `json:"horarioFastApply"`
	Google      *period `json:"horarioGoogle"`
	DetectedAt  int64   `json:"detectadaEm"`
}

func (p *person) divergences() []divergence {
	p.t.Helper()
	return want[[]divergence](p.t, p.do(http.MethodGet, path+"/divergences", ""), http.StatusOK)
}

// onlyDivergence fails when there is not exactly one.
func (p *person) onlyDivergence() divergence {
	p.t.Helper()
	found := p.divergences()
	if len(found) != 1 {
		p.t.Fatalf("there are %d divergences, want 1: %+v", len(found), found)
	}
	return found[0]
}

// check makes every account due and reads the events back until nothing is, as the API does every 15 minutes.
func (a *testAPI) check(t *testing.T) {
	t.Helper()
	a.exec(t, `UPDATE google_connection SET check_at = now()`)
	for range 100 {
		if !a.app.Calendar.CheckDue(t.Context()) {
			return
		}
	}
	t.Fatal("the check never ran out of work")
}

// published is Maria with one interview in Ana's Google.
func published(t *testing.T) (api *testAPI, maria *person, item interview, startsAt time.Time) {
	t.Helper()
	api = newAPI(t)
	maria = api.login(t, "maria")
	startsAt = minute(48 * time.Hour)
	item = maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", startsAt, 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)
	return api, maria, item, startsAt
}

// move drags the event to another time in Google, which writes it in another zone.
func (a *testAPI) move(t *testing.T, account, summary string, start, end time.Time) {
	t.Helper()
	a.google.EditEventAsPerson(account, a.event(t, account, summary).ID, map[string]any{
		"start": map[string]any{"dateTime": start.UTC().Format(time.RFC3339), "timeZone": "UTC"},
		"end":   map[string]any{"dateTime": end.UTC().Format(time.RFC3339), "timeZone": "UTC"},
	})
}

func (p *person) interviewBody(id string) string {
	p.t.Helper()
	return readAll(p.t, p.do(http.MethodGet, "/v1/interviews/"+id, ""))
}

func TestAnEventMovedInGoogleIsADivergenceAndTheInterviewStays(t *testing.T) {
	api, maria, item, startsAt := published(t)
	before := maria.interviewBody(item.ID)
	moved := startsAt.Add(3 * time.Hour)
	api.move(t, "ana", "Entrevista · Tacto", moved, moved.Add(time.Hour))
	api.check(t)

	got := maria.onlyDivergence()
	if got.InterviewID != item.ID || got.Kind != "horario_alterado" || got.DetectedAt == 0 {
		t.Errorf("the divergence is %+v", got)
	}
	if want := (period{startsAt.UnixMilli(), startsAt.Add(time.Hour).UnixMilli()}); got.FastApply != want {
		t.Errorf("the FastApply time is %+v, want %+v", got.FastApply, want)
	}
	if want := (period{moved.UnixMilli(), moved.Add(time.Hour).UnixMilli()}); got.Google == nil || *got.Google != want {
		t.Errorf("the Google time is %+v, want %+v", got.Google, want)
	}
	if after := maria.interviewBody(item.ID); after != before {
		t.Errorf("the interview changed from %s to %s", before, after)
	}

	// The check only reads: the sync finds nothing to send, and the event stays where the person left it.
	api.sync(t)
	if start := api.event(t, "ana", "Entrevista · Tacto").Start; start != moved.UTC().Format(time.RFC3339) {
		t.Errorf("the event went to %s", start)
	}
	if state := maria.connection(); state.State != "conectada" || state.CheckedAt == nil || state.Pending != 0 {
		t.Errorf("the connection is %+v", state)
	}
}

func TestOnlyTheEndMovingIsADivergenceToo(t *testing.T) {
	api, maria, _, startsAt := published(t)
	api.move(t, "ana", "Entrevista · Tacto", startsAt, startsAt.Add(90*time.Minute))
	api.check(t)
	if got := maria.onlyDivergence(); got.Google == nil || got.Google.EndsAt != startsAt.Add(90*time.Minute).UnixMilli() {
		t.Errorf("the divergence is %+v", got)
	}
}

func TestAnEventThatBecameAllDayHasNoTimeInGoogle(t *testing.T) {
	api, maria, _, startsAt := published(t)
	api.google.EditEventAsPerson("ana", api.event(t, "ana", "Entrevista · Tacto").ID, map[string]any{
		"start": map[string]any{"date": startsAt.Format(time.DateOnly)},
		"end":   map[string]any{"date": startsAt.AddDate(0, 0, 1).Format(time.DateOnly)},
	})
	api.check(t)
	if got := maria.onlyDivergence(); got.Kind != "horario_alterado" || got.Google != nil {
		t.Errorf("the divergence is %+v", got)
	}
}

func TestAnEventDeletedInGoogleIsRemovedAndTheSyncGoesOn(t *testing.T) {
	for _, name := range []string{"cancelled", "forgotten"} {
		t.Run(name, func(t *testing.T) {
			api, maria, item, startsAt := published(t)
			id := api.event(t, "ana", "Entrevista · Tacto").ID
			if name == "cancelled" {
				api.google.DeleteEventAsPerson("ana", id)
			} else {
				api.google.ForgetEvent("ana", id)
			}
			api.check(t)
			if got := maria.onlyDivergence(); got.InterviewID != item.ID || got.Kind != "removido" || got.Google != nil {
				t.Errorf("the divergence is %+v", got)
			}
			if state := maria.connection(); state.State != "conectada" || state.Failing || state.Refused != 0 {
				t.Errorf("the connection is %+v", state)
			}

			// The rule of #35 stays: the next change in the FastApply brings the event back.
			maria.reschedule(item, "Entrevista", startsAt.Add(time.Hour), 60, saoPaulo)
			if found := maria.divergences(); len(found) != 0 {
				t.Errorf("with the change on its way there are still %+v", found)
			}
			api.sync(t)
			api.event(t, "ana", "Entrevista · Tacto")
			api.check(t)
			if found := maria.divergences(); len(found) != 0 {
				t.Errorf("after the event came back there are %+v", found)
			}
		})
	}
}

// Also covers what the FastApply itself wrote: creating, rescheduling and a new reminder are never divergences.
func TestWhatTheFastApplyWroteIsNoDivergence(t *testing.T) {
	api, maria, item, startsAt := published(t)
	api.check(t)
	if found := maria.divergences(); len(found) != 0 {
		t.Errorf("after creating there are %+v", found)
	}
	maria.reschedule(item, "Entrevista", startsAt.Add(5*time.Hour+30*time.Second), 45, "Europe/Lisbon")
	api.check(t) // before the send: Google still has the old time
	if found := maria.divergences(); len(found) != 0 {
		t.Errorf("before the send there are %+v", found)
	}
	api.sync(t)
	maria.adjust(map[string]any{"lembrete": 60})
	api.sync(t)

	before, body := api.event(t, "ana", "Entrevista · Tacto"), maria.interviewBody(item.ID)
	api.check(t)
	if found := maria.divergences(); len(found) != 0 {
		t.Errorf("after rescheduling there are %+v", found)
	}
	if after := api.event(t, "ana", "Entrevista · Tacto"); after.Start != before.Start || after.ID != before.ID || maria.interviewBody(item.ID) != body {
		t.Error("the check changed something")
	}
}

func TestADivergenceKeepsItsDateAndEndsWhenUndone(t *testing.T) {
	api, maria, _, startsAt := published(t)
	moved := startsAt.Add(3 * time.Hour)
	api.move(t, "ana", "Entrevista · Tacto", moved, moved.Add(time.Hour))
	api.check(t)
	first := maria.onlyDivergence()
	api.check(t)
	if again := maria.onlyDivergence(); again.DetectedAt != first.DetectedAt {
		t.Errorf("the same divergence went from %d to %d", first.DetectedAt, again.DetectedAt)
	}

	api.google.EditEventAsPerson("ana", api.event(t, "ana", "Entrevista · Tacto").ID, map[string]any{"colorId": "5"})
	api.move(t, "ana", "Entrevista · Tacto", startsAt, startsAt.Add(time.Hour))
	api.check(t)
	if found := maria.divergences(); len(found) != 0 {
		t.Errorf("back at its time there are %+v", found)
	}
}

func TestAFailedCheckGoesOnLaterFromWhereItStopped(t *testing.T) {
	for name, failure := range map[string]struct {
		status int
		reason string
	}{
		"limited":     {http.StatusForbidden, "rateLimitExceeded"},
		"too many":    {http.StatusTooManyRequests, "rateLimitExceeded"},
		"unavailable": {http.StatusServiceUnavailable, "backendError"},
	} {
		t.Run(name, func(t *testing.T) {
			api := newAPI(t)
			maria := api.login(t, "maria")
			maria.many(3)
			maria.connect("ana")
			api.sync(t)
			api.google.DeleteEventAsPerson("ana", api.event(t, "ana", "Conversa 1 · Lote").ID)
			api.google.DeleteEventAsPerson("ana", api.event(t, "ana", "Conversa 3 · Lote").ID)
			first, releaseFirst := api.google.Hold("read the event")
			second, releaseSecond := api.google.Hold("read the event")
			t.Cleanup(releaseFirst)
			t.Cleanup(releaseSecond)
			api.exec(t, `UPDATE google_connection SET check_at = now()`)
			done := make(chan struct{})
			go func() {
				defer close(done)
				api.app.Calendar.CheckDue(t.Context())
			}()
			waitFor(t, first, "the check never started")
			releaseFirst()
			waitFor(t, second, "the second read never started")
			api.google.FailNext("read the event", failure.status, failure.reason, 1)
			releaseSecond()
			waitFor(t, done, "the check never ended")

			state := maria.connection()
			if state.State != "conectada" || state.Failing || state.CheckedAt != nil {
				t.Errorf("after the failure the connection is %+v", state)
			}
			var wait float64
			if err := api.pool.QueryRow(t.Context(), `SELECT extract(epoch FROM check_at - now())::float8 FROM google_connection`).Scan(&wait); err != nil {
				t.Fatal(err)
			}
			if wait < 50 || wait > 62 {
				t.Errorf("the next check is in %.0f s, want about a minute", wait)
			}

			api.check(t)
			if found := maria.divergences(); len(found) != 2 {
				t.Errorf("after the retry there are %d divergences, want 2: %+v", len(found), found)
			}
			if maria.connection().CheckedAt == nil {
				t.Error("the finished round left no date")
			}
			if reads := api.google.Reads(); len(reads) != 4 {
				t.Errorf("%d reads, want 3 and the one that failed: %v", len(reads), reads)
			}
		})
	}
}

func TestARevokedAccessStopsTheCheckAndAsksToReconnect(t *testing.T) {
	api, maria, _, _ := published(t)
	api.google.Revoke("ana")
	api.check(t)
	if state := maria.connection(); state.State != "reconectar" {
		t.Errorf("the connection is %+v", state)
	}
	if reads := api.google.Reads(); len(reads) != 0 {
		t.Errorf("without access the check read %v", reads)
	}
}

func TestPausedOrDisconnectedNothingIsRead(t *testing.T) {
	api, maria, _, _ := published(t)
	api.google.DeleteEventAsPerson("ana", api.event(t, "ana", "Entrevista · Tacto").ID)
	api.check(t)
	maria.onlyDivergence()
	calls := api.google.Calls()

	maria.adjust(map[string]any{"enviarEntrevistas": false})
	api.check(t)
	maria.act("disconnect")
	api.check(t)
	if api.google.Calls() != calls {
		t.Error("the check called Google while paused or disconnected")
	}
	if found := maria.divergences(); len(found) != 0 {
		t.Errorf("disconnected there are %+v", found)
	}
	if state := maria.connection(); state.State != "desconectada" || !state.CanReconnect {
		t.Errorf("the connection is %+v", state)
	}
}

// A pause, a disconnect or the stop signal during a read lets it finish, and no other starts.
func TestNoReadStartsAfterAPauseADisconnectOrAStop(t *testing.T) {
	for _, signal := range []string{"pause", "disconnect", "stop"} {
		t.Run(signal, func(t *testing.T) {
			api := newAPI(t)
			maria := api.login(t, "maria")
			maria.many(3)
			maria.connect("ana")
			api.sync(t)
			api.exec(t, `UPDATE google_connection SET check_at = now()`)
			arrived, release := api.google.Hold("read the event")
			t.Cleanup(release)
			ctx, stop := context.WithCancel(t.Context())
			defer stop()
			done := make(chan struct{})
			go func() {
				defer close(done)
				api.app.Calendar.Run(ctx)
			}()
			waitFor(t, arrived, "the read never started")
			switch signal {
			case "pause":
				maria.adjust(map[string]any{"enviarEntrevistas": false})
			case "disconnect":
				maria.act("disconnect")
			}
			if signal == "stop" {
				stop()
			}
			release()
			if signal != "stop" {
				time.Sleep(200 * time.Millisecond)
				stop()
			}
			waitFor(t, done, "the API never stopped")
			if reads := api.google.Reads(); len(reads) != 1 {
				t.Errorf("after the %s there were %d reads, want only the one in flight", signal, len(reads))
			}
		})
	}
}

func TestOtherEventsAreNeverReadNorShown(t *testing.T) {
	api, maria, _, startsAt := published(t)
	ours := api.event(t, "ana", "Entrevista · Tacto").ID
	secret := map[string]any{
		"summary": "Consulta secreta",
		"start":   map[string]any{"dateTime": startsAt.Format(time.RFC3339)},
		"end":     map[string]any{"dateTime": startsAt.Add(time.Hour).Format(time.RFC3339)},
	}
	api.google.AddEventAsPerson("ana", "FastApply", "pessoal1", secret)
	api.google.AddEventAsPerson("ana", "Família", "pessoal2", secret)
	api.check(t)
	if reads := api.google.Reads(); !slices.Equal(reads, []string{ours}) {
		t.Errorf("the check read %v, want only %s", reads, ours)
	}
	if found := maria.divergences(); len(found) != 0 {
		t.Errorf("there are %+v", found)
	}
	if strings.Contains(api.logs.String(), "secreta") {
		t.Error("the log has a personal event")
	}
}

func TestEachAccountSeesOnlyItsOwnDivergences(t *testing.T) {
	api, maria, item, _ := published(t)
	joao := api.login(t, "joao")
	other := joao.schedule(joao.apply("Nimbus", "Dev"), "Conversa", minute(72*time.Hour), 30, saoPaulo)
	joao.connect("bia")
	api.sync(t)
	api.google.DeleteEventAsPerson("ana", api.event(t, "ana", "Entrevista · Tacto").ID)
	api.check(t)
	if got := maria.onlyDivergence(); got.InterviewID != item.ID {
		t.Errorf("Maria sees %+v", got)
	}
	if found := joao.divergences(); len(found) != 0 {
		t.Errorf("Joao sees %+v", found)
	}
	api.google.DeleteEventAsPerson("bia", api.event(t, "bia", "Conversa · Nimbus").ID)
	api.check(t)
	if got := joao.onlyDivergence(); got.InterviewID != other.ID {
		t.Errorf("Joao sees %+v", got)
	}
	maria.onlyDivergence()
	if status := api.visitor(t).do(http.MethodGet, path+"/divergences", "").StatusCode; status != http.StatusUnauthorized {
		t.Errorf("without a session the list answered %d", status)
	}
}

// What was read before a change of the FastApply is old, and must not become a divergence.
func TestAChangeDuringTheReadIsNoDivergence(t *testing.T) {
	api, maria, item, startsAt := published(t)
	api.exec(t, `UPDATE google_connection SET check_at = now()`)
	arrived, release := api.google.Hold("read the event")
	t.Cleanup(release)
	done := make(chan struct{})
	go func() {
		defer close(done)
		api.app.Calendar.CheckDue(t.Context())
	}()
	waitFor(t, arrived, "the read never started")
	// Google gets the new time before it answers the check, which still compares with the old one.
	maria.reschedule(item, "Entrevista", startsAt.Add(time.Hour), 60, saoPaulo)
	api.sync(t)
	release()
	waitFor(t, done, "the check never ended")
	if found := maria.divergences(); len(found) != 0 {
		t.Errorf("there are %+v", found)
	}
}

func TestManyEventsAreReadInBatchesOnceEach(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.many(60)
	maria.connect("ana")
	api.sync(t)
	api.exec(t, `UPDATE google_connection SET check_at = now()`)
	api.app.Calendar.CheckDue(t.Context())
	if reads := api.google.Reads(); len(reads) != 25 {
		t.Errorf("the first batch read %d events, want 25", len(reads))
	}
	api.check(t)
	reads := api.google.Reads()
	slices.Sort(reads)
	if len(reads) != 60 || len(slices.Compact(reads)) != 60 {
		t.Errorf("%d reads, want each of the 60 events once", len(reads))
	}
	if api.app.Calendar.CheckDue(t.Context()) {
		t.Error("another check is due right after the round")
	}
}

func TestADeletedCalendarIsNotManyRemovedEvents(t *testing.T) {
	api, maria, _, _ := published(t)
	api.google.DeleteCalendarAsPerson("ana", "FastApply")
	api.check(t)
	if state := maria.connection(); state.State != "agenda_apagada" {
		t.Errorf("the connection is %+v", state)
	}
	if found := maria.divergences(); len(found) != 0 {
		t.Errorf("there are %+v", found)
	}
}

// Going to another Google account leaves the old calendar behind, and the check must not blame the new connection.
func TestTheCheckWaitsForTheCalendarOfANewConnection(t *testing.T) {
	api, maria, _, _ := published(t)
	maria.connect("bia")
	api.check(t)
	if state := maria.connection(); state.State != "conectada" || len(api.google.Reads()) != 0 {
		t.Errorf("before the first send the connection is %+v, with reads %v", state, api.google.Reads())
	}
	api.sync(t)
	api.check(t)
	if state := maria.connection(); state.State != "conectada" || state.CheckedAt == nil {
		t.Errorf("after the send the connection is %+v", state)
	}
	if found := maria.divergences(); len(found) != 0 {
		t.Errorf("there are %+v", found)
	}
}

func TestTheSyncButtonChecksRightAfter(t *testing.T) {
	api, maria, _, _ := published(t)
	api.google.DeleteEventAsPerson("ana", api.event(t, "ana", "Entrevista · Tacto").ID)
	if api.app.Calendar.CheckDue(t.Context()) {
		t.Fatal("a check was due right after the first send")
	}
	maria.act("sync")
	if !api.app.Calendar.CheckDue(t.Context()) {
		t.Fatal("no check is due after the button")
	}
	if got := maria.onlyDivergence(); got.Kind != "removido" {
		t.Errorf("the divergence is %+v", got)
	}
}
