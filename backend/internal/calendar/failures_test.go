package calendar_test

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

// Criterion 17.
func TestWithGoogleDownInterviewsStillSaveAndWait(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	first := maria.schedule(job, "Primeira", minute(24*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	api.google.FailNext("", http.StatusServiceUnavailable, "backendError", 1000)
	maria.reschedule(first, "Primeira", minute(25*time.Hour), 60, saoPaulo)
	maria.schedule(job, "Segunda", minute(48*time.Hour), 60, saoPaulo)
	third := maria.schedule(job, "Terceira", minute(72*time.Hour), 60, saoPaulo)
	third = maria.cancel(third, true)
	api.sync(t)
	state := maria.connection()
	if state.State != "conectada" || !state.Failing || state.Pending != 2 {
		t.Errorf("with Google down the connection is %+v, want conectada, failing, 2 pending", state)
	}

	maria.cancel(third, false)
	api.sync(t)
	if state := maria.connection(); !state.Failing || state.Pending != 3 {
		t.Errorf("after undoing the cancel the connection is %+v, want 3 pending", state)
	}

	api.google.Heal()
	api.passTime(t)
	api.sync(t)
	if state := maria.connection(); state.Failing || state.Pending != 0 || state.SyncedAt == nil {
		t.Errorf("with Google back the connection is %+v", state)
	}
	if got := api.event(t, "ana", "Primeira · Tacto").Start; got != minute(25*time.Hour).In(mustZone(saoPaulo)).Format(time.RFC3339) {
		t.Errorf("the rescheduled event starts at %s", got)
	}
	api.event(t, "ana", "Segunda · Tacto")
	api.event(t, "ana", "Terceira · Tacto")
}

// Criterion 18.
func TestTwoSyncsAtOnceMakeOneOfEach(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.many(30)
	maria.connect("ana")
	copies := []func(context.Context) bool{api.app.Calendar.SyncDue, api.app.Calendar.SyncDue, api.secondCopy(t, 0).SyncDue}

	start := make(chan struct{})
	var group sync.WaitGroup
	for _, syncDue := range copies {
		group.Go(func() {
			<-start
			for range 100 {
				if !syncDue(t.Context()) {
					return
				}
			}
		})
	}
	close(start)
	group.Wait()
	api.sync(t)

	if calendars := api.google.Calendars("ana"); len(calendars) != 1 {
		t.Errorf("Google has %d calendars, want 1", len(calendars))
	}
	seen := map[string]int{}
	for _, event := range api.google.Events("ana") {
		seen[event.Summary]++
	}
	if len(seen) != 30 {
		t.Errorf("Google has %d interviews, want 30", len(seen))
	}
	for summary, count := range seen {
		if count != 1 {
			t.Errorf("%q is in Google %d times", summary, count)
		}
	}
}

// Criterion 18: while one copy holds the account, the other does not call Google for it.
func TestACopyLeavesAloneTheAccountAnotherIsSyncing(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")

	finish := api.syncHeld(t, "create the event")
	calls := api.google.Calls()
	if api.secondCopy(t, 0).SyncDue(t.Context()) || api.google.Calls() != calls {
		t.Error("the second copy synced an account the first one holds")
	}
	if state := maria.connection(); !state.Syncing {
		t.Errorf("during the sync the connection is %+v", state)
	}
	finish()
	api.event(t, "ana", "Entrevista · Tacto")
}

// Criterion 19: the event was made, but its answer never came back.
func TestALostAnswerIsReadBackInsteadOfMadeTwice(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.google.LoseNextAnswer("create the event", http.StatusServiceUnavailable)
	api.sync(t)
	if state := maria.connection(); !state.Failing || state.Pending != 1 {
		t.Errorf("after the lost answer the connection is %+v", state)
	}

	api.passTime(t)
	api.sync(t)
	if event := api.event(t, "ana", "Entrevista · Tacto"); strings.Contains(event.ID, "g") {
		t.Errorf("the event got a new id %q instead of being found", event.ID)
	}
	if state := maria.connection(); state.Failing || state.Pending != 0 {
		t.Errorf("after reading it back the connection is %+v", state)
	}
}

// Criterion 19: an API killed while it held the account.
func TestAnotherSyncTakesOverWithinAMinuteOfAKilledOne(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.google.LoseNextAnswer("create the event", http.StatusServiceUnavailable)
	api.sync(t)
	// The killed copy had claimed it again, and never let go.
	api.exec(t, `UPDATE google_connection SET retry_at = NULL, lease_token = uuidv7(), lease_until = now() + interval '60 seconds'
		WHERE account_id = $1`, maria.id)

	calls := api.google.Calls()
	api.sync(t)
	if api.google.Calls() != calls {
		t.Error("a sync called Google while another held the account")
	}
	var left time.Duration
	if err := api.pool.QueryRow(t.Context(), `SELECT lease_until - now() FROM google_connection WHERE account_id = $1`, maria.id).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left > time.Minute {
		t.Errorf("the account stays held for %v", left)
	}

	api.exec(t, `UPDATE google_connection SET lease_until = now() - interval '1 millisecond' WHERE account_id = $1`, maria.id)
	api.sync(t)
	api.event(t, "ana", "Entrevista · Tacto")
	if state := maria.connection(); state.Pending != 0 || state.Syncing {
		t.Errorf("after taking over the connection is %+v", state)
	}
}

// Criterion 19: a calendar made in Google whose id never came back is out of reach, and stays empty.
func TestALostCalendarLeavesOneEmptyAndTheEventsInTheOther(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	maria.schedule(job, "Primeira", minute(24*time.Hour), 60, saoPaulo)
	maria.schedule(job, "Segunda", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.google.LoseNextAnswer("create the calendar", http.StatusServiceUnavailable)
	api.sync(t)
	api.passTime(t)
	api.sync(t)

	calendars := api.google.CalendarIDs("ana")
	if len(calendars) != 2 {
		t.Fatalf("Google has %d calendars, want the lost one and the one in use", len(calendars))
	}
	events := api.google.Events("ana")
	if len(events) != 2 {
		t.Errorf("Google has %d events, want 2", len(events))
	}
	for _, event := range events {
		if event.Calendar != calendars[1] {
			t.Errorf("%q is in %s, want the calendar in use, %s", event.Summary, event.Calendar, calendars[1])
		}
	}
}

// Criterion 20.
func TestRevokedAccessAsksToReconnectAndStopsTheCalls(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	item := maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	api.google.Revoke("ana")
	item = maria.reschedule(item, "Entrevista", minute(49*time.Hour), 60, saoPaulo)
	api.sync(t)
	if state := maria.connection(); state.State != "reconectar" || state.CanReconnect {
		t.Errorf("with the access revoked the connection is %+v", state)
	}
	calls := api.google.Calls()
	maria.reschedule(item, "Entrevista", minute(50*time.Hour), 60, saoPaulo)
	api.sync(t)
	if api.google.Calls() != calls {
		t.Error("the sync kept calling Google with the access revoked")
	}

	maria.connect("ana")
	api.sync(t)
	if got := api.event(t, "ana", "Entrevista · Tacto").Start; got != minute(50*time.Hour).In(mustZone(saoPaulo)).Format(time.RFC3339) {
		t.Errorf("after connecting again the event starts at %s", got)
	}
	if state := maria.connection(); state.State != "conectada" {
		t.Errorf("after connecting again the connection is %+v", state)
	}
}

// Criterion 20: a copy with another key leaves the account alone, and the right key brings it back.
func TestTheRightKeyBringsTheConnectionBack(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	item := maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	other := newAPIOn(t, api.pool, testConfig("outra chave"))
	maria.api = other
	maria.reschedule(item, "Entrevista", minute(49*time.Hour), 60, saoPaulo)
	if state := maria.connection(); state.State != "reconectar" || state.CanReconnect {
		t.Errorf("with another key the connection is %+v", state)
	}
	other.sync(t)

	maria.api = api
	if state := maria.connection(); state.State != "conectada" || state.Pending != 1 {
		t.Errorf("back on the right key the connection is %+v", state)
	}
	api.sync(t)
	if got := api.event(t, "ana", "Entrevista · Tacto").Start; got != minute(49*time.Hour).In(mustZone(saoPaulo)).Format(time.RFC3339) {
		t.Errorf("back on the right key the event starts at %s", got)
	}
}

// Criterion 20: a wrong client secret is ours to fix, and does not bother the person.
func TestABadClientIsATemporaryFailure(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.google.FailNext("token", http.StatusUnauthorized, "invalid_client", 1)
	api.sync(t)
	if state := maria.connection(); state.State != "conectada" || !state.Failing || state.Pending != 1 {
		t.Errorf("with a bad client the connection is %+v", state)
	}
	if api.waitSeconds(t, maria.id) <= 0 {
		t.Error("a bad client did not wait before trying again")
	}
}

// Criterion 20: Google forbids one event, and the calendar is still reachable.
func TestAForbiddenEventGetsANewID(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	changed := maria.schedule(job, "Remarcada", minute(24*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)
	before := api.event(t, "ana", "Remarcada · Tacto").ID

	api.google.FailNext("create the event", http.StatusForbidden, "forbidden", 1)
	maria.schedule(job, "Nova", minute(12*time.Hour), 60, saoPaulo) // sent first, so its failure is not taken by the other
	api.google.FailNext("read the event", http.StatusForbidden, "forbidden", 1)
	maria.reschedule(changed, "Remarcada", minute(25*time.Hour), 60, saoPaulo)
	api.sync(t)

	if state := maria.connection(); state.State != "conectada" || state.Failing || state.Pending != 0 {
		t.Errorf("after the forbidden events the connection is %+v", state)
	}
	if event := api.event(t, "ana", "Nova · Tacto"); !strings.HasSuffix(event.ID, "g1") {
		t.Errorf("the forbidden new event kept the id %q", event.ID)
	}
	var newer string
	for _, event := range api.google.Events("ana") {
		if event.Summary == "Remarcada · Tacto" && event.ID != before {
			newer = event.Start
		}
	}
	if newer != minute(25*time.Hour).In(mustZone(saoPaulo)).Format(time.RFC3339) {
		t.Errorf("the forbidden event did not go to a new id at the new time, got %q", newer)
	}
}

// Criterion 21.
func TestTheWaitDoublesUpToFifteenMinutesAndASuccessEndsIt(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")

	for i, c := range []struct {
		status  int
		reason  string
		minutes float64
	}{
		{http.StatusTooManyRequests, "rateLimitExceeded", 1},
		{http.StatusInternalServerError, "backendError", 2},
		{http.StatusServiceUnavailable, "backendError", 4},
		{http.StatusForbidden, "rateLimitExceeded", 8},
		{http.StatusForbidden, "userRateLimitExceeded", 15},
		{http.StatusServiceUnavailable, "backendError", 15},
	} {
		api.google.FailNext("create the event", c.status, c.reason, 1)
		if i > 0 {
			api.passTime(t)
		}
		api.sync(t)
		wait := api.waitSeconds(t, maria.id)
		if wait < c.minutes*60-2 || wait > c.minutes*60+1 {
			t.Errorf("failure %d (%d %s) waits %.1fs, want %v minutes plus up to a second", i+1, c.status, c.reason, wait, c.minutes)
		}
		if state := maria.connection(); state.State != "conectada" || !state.Failing {
			t.Errorf("failure %d leaves the connection %+v", i+1, state)
		}
	}

	api.passTime(t)
	api.sync(t)
	if state := maria.connection(); state.Failing || state.Pending != 0 || state.SyncedAt == nil {
		t.Errorf("after the first success the connection is %+v", state)
	}
	api.google.FailNext("create the event", http.StatusServiceUnavailable, "backendError", 1)
	maria.schedule(maria.apply("Globex", "Dev"), "Outra", minute(72*time.Hour), 60, saoPaulo)
	api.sync(t)
	if wait := api.waitSeconds(t, maria.id); wait < 58 || wait > 61 {
		t.Errorf("after a success the next failure waits %.1fs, want 1 minute", wait)
	}
}

// Criterion 22.
func TestStoppingFinishesTheCallInFlightAndStartsNoOther(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	for _, title := range []string{"Primeira", "Segunda", "Terceira"} {
		maria.schedule(job, title, minute(48*time.Hour), 60, saoPaulo)
	}
	maria.connect("ana")

	arrived, release := api.google.Hold("create the event")
	t.Cleanup(release)
	ctx, stop := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		api.app.Calendar.Run(ctx)
	}()
	waitFor(t, arrived, "the call to Google never started")
	calls := api.google.Calls()
	stop()
	select {
	case <-done:
		t.Fatal("the sync stopped before its call to Google finished")
	case <-time.After(200 * time.Millisecond):
	}
	release()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("the sync did not stop")
	}

	if api.google.Calls() != calls+1 || len(api.google.Events("ana")) != 1 {
		t.Errorf("after stopping, %d calls and %d events, want only the one in flight", api.google.Calls()-calls, len(api.google.Events("ana")))
	}
	var held bool
	if err := api.pool.QueryRow(t.Context(), `SELECT lease_token IS NOT NULL OR lease_until > now() FROM google_connection WHERE account_id = $1`, maria.id).Scan(&held); err != nil {
		t.Fatal(err)
	}
	if held {
		t.Error("the account stayed held after stopping")
	}

	api.secondCopy(t, 0).SyncDue(t.Context())
	if events := api.google.Events("ana"); len(events) != 3 {
		t.Errorf("after starting again Google has %d events, want 3", len(events))
	}
}

// Criterion 23.
func TestABigAccountSendsFiftyAtATimeAndLetsOthersIn(t *testing.T) {
	api := newAPI(t)
	big := api.login(t, "maria")
	big.many(200)
	small := api.login(t, "joao")
	small.schedule(small.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)
	big.connect("ana")
	small.connect("bia")

	api.app.Calendar.SyncDue(t.Context())
	if state := small.connection(); state.Pending != 0 {
		t.Errorf("after one round the small account is %+v", state)
	}
	if state := big.connection(); state.Pending != 150 || state.SyncedAt != nil {
		t.Errorf("after one round the big account is %+v, want 150 left", state)
	}
}

// Criterion 23: with more accounts than sync at once, the one left out goes first in the next round.
func TestEveryAccountGetsATurn(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.login(t, "maria"), api.login(t, "joao")
	maria.many(60)
	joao.many(60)
	maria.connect("ana")
	joao.connect("bia")
	oneAtATime := api.secondCopy(t, 1)

	oneAtATime.SyncDue(t.Context())
	oneAtATime.SyncDue(t.Context())
	for _, someone := range []*person{maria, joao} {
		if state := someone.connection(); state.Pending != 10 {
			t.Errorf("after two rounds of one account each, %s has %d left, want 10", someone.id, state.Pending)
		}
	}
	api.sync(t)
	if got := len(api.google.Events("ana")) + len(api.google.Events("bia")); got != 120 {
		t.Errorf("Google has %d events, want 120", got)
	}
}

// Criterion 24.
func TestARefusedEventWaitsForAChange(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	job := maria.apply("Tacto", "Dev")
	refused := maria.schedule(job, "Recusada", minute(24*time.Hour), 60, saoPaulo)
	maria.schedule(job, "Aceita", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.google.FailNext("create the event", http.StatusBadRequest, "invalid", 1)
	api.sync(t)

	state := maria.connection()
	// Criterion 25: with an event refused, not everything was confirmed, so the time of the last sync stays.
	if state.Refused != 1 || state.Pending != 0 || state.Failing || state.SyncedAt != nil {
		t.Errorf("after the refusal the connection is %+v", state)
	}
	api.event(t, "ana", "Aceita · Tacto")
	calls := api.google.Calls()
	maria.schedule(job, "Mais uma", minute(72*time.Hour), 60, saoPaulo)
	api.sync(t)
	if api.google.Calls() != calls+1 {
		t.Errorf("another change made %d calls, want only the new event", api.google.Calls()-calls)
	}

	maria.reschedule(refused, "Recusada", minute(25*time.Hour), 60, saoPaulo)
	api.sync(t)
	api.event(t, "ana", "Recusada · Tacto")
	if state := maria.connection(); state.Refused != 0 || state.Pending != 0 || state.SyncedAt == nil {
		t.Errorf("after the change the connection is %+v", state)
	}
}

// Criterion 21: the first batch Google takes ends the wait, even with more batches to go.
func TestABatchSentEndsTheWaitBeforeTheLastOne(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.many(60)
	maria.connect("ana")
	api.google.FailNext("create the event", http.StatusServiceUnavailable, "backendError", 1)
	api.sync(t)
	if state := maria.connection(); !state.Failing {
		t.Fatalf("after the failure the connection is %+v", state)
	}

	api.passTime(t)
	api.app.Calendar.SyncDue(t.Context())
	if state := maria.connection(); state.Failing || state.Pending != 10 || api.waitSeconds(t, maria.id) != -1 {
		t.Errorf("after a batch of 50 sent the connection is %+v, waiting %.1fs", state, api.waitSeconds(t, maria.id))
	}
	api.google.FailNext("create the event", http.StatusServiceUnavailable, "backendError", 1)
	api.app.Calendar.SyncDue(t.Context())
	if wait := api.waitSeconds(t, maria.id); wait < 58 || wait > 61 {
		t.Errorf("a failure after a batch sent waits %.1fs, want 1 minute", wait)
	}
}
