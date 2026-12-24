package calendar_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"
)

func (p *person) post(action string, headers ...string) *http.Response {
	p.t.Helper()
	return p.do(http.MethodPost, path+"/"+action, "", headers...)
}

// act presses a button of the Google card and expects it to work.
func (p *person) act(action string) connection {
	p.t.Helper()
	return want[connection](p.t, p.post(action), http.StatusOK)
}

func (p *person) refused(action string, status int) string {
	p.t.Helper()
	response := p.post(action)
	body := readAll(p.t, response)
	if response.StatusCode != status {
		p.t.Errorf("%s answered %d, want %d: %s", action, response.StatusCode, status, body)
	}
	return body
}

// Criterion 25: the button sends a first batch at once, and the rest goes on alone.
func TestSyncSendsNowAndTheRestGoesOnAlone(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.many(200)
	maria.connect("ana")

	started := time.Now()
	state := maria.act("sync")
	if took := time.Since(started); took > 10*time.Second {
		t.Errorf("the sync answered in %v", took)
	}
	if !state.Syncing || state.Pending != 150 || state.SyncedAt != nil {
		t.Errorf("after the button the connection is %+v, want syncing with 150 left", state)
	}
	api.sync(t)
	if state := maria.connection(); state.Syncing || state.Pending != 0 || state.SyncedAt == nil {
		t.Errorf("after the rest the connection is %+v", state)
	}
	if events := api.google.Events("ana"); len(events) != 200 {
		t.Errorf("Google has %d events, want 200", len(events))
	}
}

// Criterion 25: the button skips the wait after a failure, and keeps the last good time when Google fails again.
func TestSyncSkipsTheWaitAndKeepsTheLastGoodTime(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	maria.schedule(job, "Primeira", minute(24*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)
	before := maria.connection().SyncedAt

	maria.schedule(job, "Segunda", minute(48*time.Hour), 60, saoPaulo)
	api.google.FailNext("create the event", http.StatusServiceUnavailable, "backendError", 2)
	api.sync(t)
	if api.waitSeconds(t, maria.id) <= 0 {
		t.Fatal("the failure did not make the account wait")
	}
	state := maria.act("sync")
	if !state.Failing || state.SyncedAt == nil || *state.SyncedAt != *before || state.Pending != 1 {
		t.Errorf("with Google still failing the button gives %+v, want the time of the last sync", state)
	}

	state = maria.act("sync")
	if state.Failing || state.Pending != 0 || *state.SyncedAt == *before {
		t.Errorf("with Google back the button gives %+v", state)
	}
	api.event(t, "ana", "Segunda · Tacto")
}

// Criterion 25: only a connected account, sending, can sync.
func TestSyncNeedsAConnectionThatSends(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.refused("sync", http.StatusConflict)

	maria.connect("ana")
	maria.adjust(map[string]any{"enviarEntrevistas": false})
	if body := maria.refused("sync", http.StatusConflict); !strings.Contains(body, "pausado") {
		t.Errorf("paused, the sync says %s", body)
	}
	maria.adjust(map[string]any{"enviarEntrevistas": true})
	maria.act("disconnect")
	maria.refused("sync", http.StatusConflict)

	maria.act("reconnect")
	api.google.Revoke("ana")
	maria.act("sync")
	if body := maria.refused("sync", http.StatusConflict); !strings.Contains(body, "recusou") {
		t.Errorf("with the access refused, the sync says %s", body)
	}
	if calls := api.google.Calls(); calls != 0 {
		t.Errorf("the refused syncs made %d calls", calls)
	}
}

// Criteria 18 and 25: the button does not start a second pass beside the one running.
func TestSyncDuringASyncStartsNoOther(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	maria.schedule(job, "Primeira", minute(24*time.Hour), 60, saoPaulo)
	maria.schedule(job, "Segunda", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")

	finish := api.syncHeld(t, "create the event")
	calls := api.google.Calls()
	if state := maria.act("sync"); !state.Syncing {
		t.Errorf("during a sync the button gives %+v", state)
	}
	if api.google.Calls() != calls {
		t.Error("the button called Google while another pass held the account")
	}
	finish()
	api.sync(t)
	if events := api.google.Events("ana"); len(events) != 2 || len(api.google.CalendarIDs("ana")) != 1 {
		t.Errorf("Google has %d events in %d calendars, want 2 in 1", len(events), len(api.google.CalendarIDs("ana")))
	}
}

// Criterion 24: the button tries a refused event again.
func TestSyncTriesARefusedEventAgain(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Recusada", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.google.FailNext("create the event", http.StatusBadRequest, "invalid", 1)
	api.sync(t)
	if state := maria.connection(); state.Refused != 1 || state.SyncedAt != nil {
		t.Fatalf("after the refusal the connection is %+v", state)
	}
	if state := maria.act("sync"); state.Refused != 0 || state.Pending != 0 || state.SyncedAt == nil {
		t.Errorf("after the button the connection is %+v", state)
	}
	api.event(t, "ana", "Recusada · Tacto")
}

// Criterion 26.
func TestPausingStartsNoNewCall(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	for _, title := range []string{"Primeira", "Segunda", "Terceira"} {
		maria.schedule(job, title, minute(48*time.Hour), 60, saoPaulo)
	}
	maria.connect("ana")

	finish := api.syncHeld(t, "create the event")
	calls := api.google.Calls()
	maria.adjust(map[string]any{"enviarEntrevistas": false})
	finish()
	if api.google.Calls() != calls+1 {
		t.Errorf("after pausing, %d calls, want only the one in flight", api.google.Calls()-calls)
	}

	maria.schedule(job, "Quarta", minute(72*time.Hour), 60, saoPaulo)
	api.sync(t)
	if api.google.Calls() != calls+1 || len(api.google.Events("ana")) != 1 {
		t.Errorf("paused, the sync went on: %d events", len(api.google.Events("ana")))
	}
	if state := maria.connection(); state.Sending || state.Syncing || state.State != "conectada" {
		t.Errorf("paused, the connection is %+v", state)
	}
}

// Criterion 27.
func TestResumingSendsWhatChangedDuringThePause(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	moved := maria.schedule(job, "Remarcada", minute(24*time.Hour), 60, saoPaulo)
	dropped := maria.schedule(job, "Cancelada", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	maria.adjust(map[string]any{"enviarEntrevistas": false})
	maria.reschedule(moved, "Remarcada", minute(26*time.Hour), 60, saoPaulo)
	maria.cancel(dropped, true)
	maria.schedule(job, "Nova", minute(72*time.Hour), 60, saoPaulo)
	calls := api.google.Calls()
	api.sync(t)
	if api.google.Calls() != calls {
		t.Error("paused, the changes went to Google")
	}

	maria.adjust(map[string]any{"enviarEntrevistas": true})
	api.sync(t)
	if got := api.event(t, "ana", "Remarcada · Tacto").Start; got != minute(26*time.Hour).In(mustZone(saoPaulo)).Format(time.RFC3339) {
		t.Errorf("after resuming the rescheduled event starts at %s", got)
	}
	api.event(t, "ana", "Nova · Tacto")
	if events := api.google.Events("ana"); len(events) != 2 {
		t.Errorf("after resuming Google has %d events, want the cancelled one gone", len(events))
	}
}

// Criterion 28.
func TestAdjustRefusesWhatItCannotUse(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	if response := maria.do(http.MethodPatch, path, `{"lembrete": 60}`); response.StatusCode != http.StatusConflict {
		t.Errorf("disconnected, adjusting answered %d", response.StatusCode)
	}
	maria.connect("ana")

	for body, field := range map[string]string{
		`{"lembrete": 15}`:                             "lembrete",
		`{"lembrete": "30"}`:                           "lembrete",
		`{"enviarEntrevistas": "sim"}`:                 "enviarEntrevistas",
		`{"enviarEntrevistas": false, "lembrete": 45}`: "lembrete",
		`{}`: "enviarEntrevistas",
		`{"enviarEntrevistas": null, "lembrete": null}`: "lembrete",
	} {
		response := maria.do(http.MethodPatch, path, body)
		text := readAll(t, response)
		if response.StatusCode != http.StatusUnprocessableEntity || !strings.Contains(text, `"`+field+`"`) {
			t.Errorf("%s answered %d: %s, want 422 naming %s", body, response.StatusCode, text, field)
		}
	}
	if state := maria.connection(); !state.Sending || state.Reminder != 30 {
		t.Errorf("after the refusals the connection is %+v", state)
	}
}

// Criterion 29.
func TestDisconnectingKeepsTheEventsAndStopsTheCalls(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	maria.schedule(job, "Primeira", minute(24*time.Hour), 60, saoPaulo)
	maria.schedule(job, "Segunda", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")

	finish := api.syncHeld(t, "create the event")
	calls := api.google.Calls()
	state := maria.act("disconnect")
	finish()
	if state.State != "desconectada" || !state.CanReconnect || state.Syncing {
		t.Errorf("after disconnecting the connection is %+v", state)
	}
	if api.google.Calls() != calls+1 {
		t.Errorf("after disconnecting, %d calls, want only the one in flight", api.google.Calls()-calls)
	}

	maria.schedule(job, "Terceira", minute(72*time.Hour), 60, saoPaulo)
	api.sync(t)
	if api.google.Calls() != calls+1 || len(api.google.Events("ana")) != 1 {
		t.Errorf("disconnected, the sync went on, or the event left Google: %d events", len(api.google.Events("ana")))
	}
	var kept bool
	if err := api.pool.QueryRow(t.Context(), `SELECT credential IS NOT NULL FROM google_connection WHERE account_id = $1`, maria.id).Scan(&kept); err != nil || !kept {
		t.Errorf("the credential was not kept: %v", err)
	}
	if again := maria.act("disconnect"); again.State != "desconectada" {
		t.Errorf("disconnecting twice gives %+v", again)
	}
}

// Criterion 30: reconnecting needs no trip to Google, and goes back to the same calendar.
func TestReconnectingGoesBackToTheSameCalendar(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	moved := maria.schedule(job, "Remarcada", minute(24*time.Hour), 60, saoPaulo)
	dropped := maria.schedule(job, "Cancelada", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	maria.act("disconnect")
	maria.reschedule(moved, "Remarcada", minute(26*time.Hour), 60, saoPaulo)
	maria.cancel(dropped, true)
	maria.schedule(job, "Nova", minute(72*time.Hour), 60, saoPaulo)
	if state := maria.act("reconnect"); state.State != "conectada" {
		t.Errorf("after reconnecting the connection is %+v", state)
	}
	api.sync(t)

	if calendars := api.google.CalendarIDs("ana"); len(calendars) != 1 {
		t.Errorf("Google has %d calendars, want the same one", len(calendars))
	}
	if got := api.event(t, "ana", "Remarcada · Tacto").Start; got != minute(26*time.Hour).In(mustZone(saoPaulo)).Format(time.RFC3339) {
		t.Errorf("after reconnecting the rescheduled event starts at %s", got)
	}
	api.event(t, "ana", "Nova · Tacto")
	if events := api.google.Events("ana"); len(events) != 2 {
		t.Errorf("after reconnecting Google has %d events, want 2", len(events))
	}
}

// Criterion 30: without a credential that works, reconnecting is refused and the person goes through Google.
func TestReconnectingNeedsACredentialThatWorks(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.refused("reconnect", http.StatusConflict)

	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.google.Revoke("ana")
	api.sync(t)
	maria.refused("reconnect", http.StatusConflict)
	if state := maria.act("disconnect"); state.CanReconnect {
		t.Errorf("with the access refused, disconnecting offers a reconnect: %+v", state)
	}
	maria.refused("reconnect", http.StatusConflict)
	if state := maria.connection(); state.State != "desconectada" {
		t.Errorf("after the refused reconnect the connection is %+v", state)
	}

	maria.connect("ana")
	api.sync(t)
	if state := maria.connection(); state.State != "conectada" || state.Pending != 0 {
		t.Errorf("after connecting through Google the connection is %+v", state)
	}
}

// Criterion 30: the same Google account keeps its calendar; another one gets its own, and the old events stay.
func TestSwitchingGoogleAccountsKeepsOneCalendarInEach(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	moved := maria.schedule(job, "Remarcada", minute(24*time.Hour), 60, saoPaulo)
	maria.schedule(job, "Fixa", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	maria.connect("ana")
	api.sync(t)
	if calendars, events := api.google.CalendarIDs("ana"), api.google.Events("ana"); len(calendars) != 1 || len(events) != 2 {
		t.Errorf("connecting the same account again left %d calendars and %d events", len(calendars), len(events))
	}

	maria.connect("bia")
	api.sync(t)
	if calendars, events := api.google.CalendarIDs("bia"), api.google.Events("bia"); len(calendars) != 1 || len(events) != 2 {
		t.Errorf("the other account has %d calendars and %d events, want 1 and 2", len(calendars), len(events))
	}
	if events := api.google.Events("ana"); len(events) != 2 {
		t.Errorf("the first account kept %d events, want 2", len(events))
	}

	maria.reschedule(moved, "Remarcada", minute(26*time.Hour), 60, saoPaulo)
	api.sync(t)
	maria.connect("ana")
	api.sync(t)
	if calendars, events := api.google.CalendarIDs("ana"), api.google.Events("ana"); len(calendars) != 1 || len(events) != 2 {
		t.Errorf("back on the first account, %d calendars and %d events, want 1 and 2", len(calendars), len(events))
	}
	for _, account := range []string{"ana", "bia"} {
		if got := api.event(t, account, "Remarcada · Tacto").Start; got != minute(26*time.Hour).In(mustZone(saoPaulo)).Format(time.RFC3339) {
			t.Errorf("in %s the rescheduled event starts at %s", account, got)
		}
	}
}

// Criterion 30: switching accounts in the middle of a sync, the new one still gets every interview.
func TestSwitchingDuringASyncSendsEverythingToTheNewAccount(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	for _, title := range []string{"Primeira", "Segunda", "Terceira"} {
		maria.schedule(job, title, minute(48*time.Hour), 60, saoPaulo)
	}
	maria.connect("ana")

	finish := api.syncHeld(t, "create the event")
	maria.connect("bia")
	finish()
	api.sync(t)

	var titles []string
	for _, event := range api.google.Events("bia") {
		titles = append(titles, event.Summary)
	}
	slices.Sort(titles)
	if !slices.Equal(titles, []string{"Primeira · Tacto", "Segunda · Tacto", "Terceira · Tacto"}) {
		t.Errorf("the new account has %v", titles)
	}
}

// Criterion 30: a calendar deleted in Google stops the sync until the person asks for a new one.
func TestADeletedCalendarWaitsForTheButton(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	moved := maria.schedule(job, "Remarcada", minute(24*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	api.google.DeleteCalendarAsPerson("ana", "FastApply")
	maria.reschedule(moved, "Remarcada", minute(26*time.Hour), 60, saoPaulo)
	api.sync(t)
	if state := maria.connection(); state.State != "agenda_apagada" {
		t.Errorf("with the calendar deleted the connection is %+v", state)
	}
	calls := api.google.Calls()
	maria.schedule(job, "Nova", minute(48*time.Hour), 60, saoPaulo)
	api.sync(t)
	if api.google.Calls() != calls || len(api.google.CalendarIDs("ana")) != 0 {
		t.Error("with the calendar deleted the sync went on, or made a calendar by itself")
	}

	if state := maria.act("sync"); state.State != "conectada" || state.Pending != 0 {
		t.Errorf("after the button the connection is %+v", state)
	}
	if calendars, events := api.google.CalendarIDs("ana"), api.google.Events("ana"); len(calendars) != 1 || len(events) != 2 {
		t.Errorf("after the button Google has %d calendars and %d events, want 1 and 2", len(calendars), len(events))
	}
}

// Criterion 30: reconnecting after the calendar was deleted makes a new one.
func TestReconnectingAfterTheCalendarWasDeletedMakesANewOne(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	maria.act("disconnect")
	api.google.DeleteCalendarAsPerson("ana", "FastApply")
	maria.act("reconnect")
	api.sync(t)
	if calendars := api.google.CalendarIDs("ana"); len(calendars) != 1 {
		t.Errorf("Google has %d calendars, want a new one", len(calendars))
	}
	api.event(t, "ana", "Entrevista · Tacto")
	if state := maria.connection(); state.State != "conectada" || state.Pending != 0 {
		t.Errorf("after reconnecting the connection is %+v", state)
	}
}

// The buttons, like every change, only work from the FastApply sites, and each acts on its own account.
func TestTheButtonsRefuseOtherSitesAndOtherAccounts(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.login(t, "maria"), api.login(t, "joao")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	for _, action := range []string{"sync", "disconnect", "reconnect"} {
		if response := maria.post(action, "Origin", "https://outro.example", "Sec-Fetch-Site", "cross-site"); response.StatusCode != http.StatusForbidden {
			t.Errorf("%s from another site answered %d", action, response.StatusCode)
		}
	}
	joao.act("disconnect")
	joao.refused("reconnect", http.StatusConflict)
	joao.refused("sync", http.StatusConflict)
	if state := maria.connection(); state.State != "conectada" {
		t.Errorf("after Joao's buttons Maria's connection is %+v", state)
	}
}

// Criteria 22, 26 and 29: a pause, a disconnect or the stop signal that arrives while the sync reads an event
// lets that read finish, and no change starts after it.
func TestNoCallStartsAfterAPauseADisconnectOrAStop(t *testing.T) {
	for _, signal := range []string{"pause", "disconnect", "stop"} {
		t.Run(signal, func(t *testing.T) {
			api := newAPI(t)
			maria := api.login(t, "maria")
			item := maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
			maria.connect("ana")
			api.sync(t)
			before := api.event(t, "ana", "Entrevista · Tacto").Start
			maria.reschedule(item, "Entrevista", minute(50*time.Hour), 60, saoPaulo)

			arrived, release := api.google.Hold("read the event")
			t.Cleanup(release)
			ctx, stop := context.WithCancel(t.Context())
			defer stop()
			done := make(chan struct{})
			go func() {
				defer close(done)
				api.app.Calendar.SyncDue(ctx)
			}()
			waitFor(t, arrived, "the read never started")
			calls := api.google.Calls()
			switch signal {
			case "pause":
				maria.adjust(map[string]any{"enviarEntrevistas": false})
			case "disconnect":
				maria.act("disconnect")
			case "stop":
				stop()
			}
			release()
			waitFor(t, done, "the sync never ended")

			if got := api.google.Calls() - calls; got != 1 {
				t.Errorf("after the %s, %d calls, want only the read in flight", signal, got)
			}
			if after := api.event(t, "ana", "Entrevista · Tacto").Start; after != before {
				t.Errorf("after the %s the event moved from %s to %s", signal, before, after)
			}
		})
	}
}

// Criterion 22: once the API is stopping, the Sync button answers without starting a pass.
func TestSyncAfterTheStopStartsNoPass(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	ctx, stop := context.WithCancel(t.Context())
	stop()
	api.app.Calendar.Run(ctx)

	if state := maria.act("sync"); state.State != "conectada" {
		t.Errorf("after the stop the button gives %+v", state)
	}
	var claimed bool
	if err := api.pool.QueryRow(t.Context(), `SELECT lease_until IS NOT NULL FROM google_connection WHERE account_id = $1`, maria.id).Scan(&claimed); err != nil {
		t.Fatal(err)
	}
	if claimed || api.google.Calls() != 0 {
		t.Error("after the stop the button started a pass")
	}
}
