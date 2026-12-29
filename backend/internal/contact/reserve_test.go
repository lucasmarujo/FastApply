package contact_test

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/lucasmarujo/FastApply/backend/internal/contact"
	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
)

const unknownID = "019b0000-0000-7000-8000-000000000000"

type reservation struct {
	row     queries.FindContactRow
	allowed bool
	err     error
}

// together starts every call at the same moment.
func together[T any](calls int, call func(n int) T) []T {
	start, results := make(chan struct{}), make(chan T, calls)
	for n := range calls {
		go func() {
			<-start
			results <- call(n)
		}()
	}
	close(start)
	all := make([]T, calls)
	for i := range all {
		all[i] = <-results
	}
	return all
}

// contest makes the calls overlap on any machine: no contact can be saved until every call that got a connection
// is waiting for a lock. Without the account lock, they have all passed the checks by then.
func contest[T any](t *testing.T, api *testAPI, calls int, call func(n int) T) []T {
	t.Helper()
	tx, err := api.pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(t.Context()) }()
	if _, err := tx.Exec(t.Context(), "LOCK TABLE recruiter_contact IN SHARE MODE"); err != nil {
		t.Fatal(err)
	}
	done := make(chan []T, 1)
	go func() { done <- together(calls, call) }()
	// This transaction holds one of the pool's connections.
	for waiting, want := 0, min(calls, int(api.pool.Config().MaxConns)-1); waiting < want && len(done) == 0; time.Sleep(5 * time.Millisecond) {
		if err := tx.QueryRow(t.Context(), `SELECT count(*) FROM pg_stat_clear_snapshot(), pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
	return <-done
}

func TestReserveSaysWhyItRefuses(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.login(t, "maria"), api.robotReady(t, "joao", 10)
	applied := maria.apply()
	maria.wantRefused(applied, contact.ErrAutomationOff)
	maria.set(`{"consentimento":true}`)
	maria.wantRefused(applied, contact.ErrAutomationOff)
	maria.set(`{"consentimento":false,"automacao":true}`)
	maria.wantRefused(applied, contact.ErrNoConsent)
	maria.set(`{"consentimento":true,"limiteDiario":1}`)
	for _, id := range []string{"x", unknownID, joao.apply()} {
		maria.wantRefused(id, contact.ErrApplicationNotFound)
	}
	joao.wantRefused(applied, contact.ErrApplicationNotFound)
	if got := maria.history(""); got.Total != 0 {
		t.Errorf("the refusals left %d contacts", got.Total)
	}
	maria.reserve(applied)
	maria.wantRefused(applied, contact.ErrAlreadyContacted)
	maria.wantRefused(maria.apply(), contact.ErrDailyLimit)
	joao.reserve(joao.apply())
}

func TestOneApplicationLetsOneContactOut(t *testing.T) {
	api := newAPI(t)
	maria := api.robotReady(t, "maria", 100)
	applied := maria.apply()
	allowed := 0
	for _, got := range contest(t, api, 20, func(n int) reservation {
		row, ok, err := api.service.Reserve(t.Context(), maria.id, maria.robot, applied, fmt.Sprintf("robot-%d", n))
		return reservation{row, ok, err}
	}) {
		switch {
		case got.allowed && got.err == nil:
			allowed++
		case got.allowed || !errors.Is(got.err, contact.ErrAlreadyContacted):
			t.Errorf("a robot got allowed %t, %v", got.allowed, got.err)
		}
	}
	if allowed != 1 || maria.history("").Total != 1 {
		t.Errorf("%d robots were allowed, and %d contacts were saved", allowed, maria.history("").Total)
	}
}

func TestApplicationsDisputeTheLastPlacesOfTheDay(t *testing.T) {
	api := newAPI(t)
	maria := api.robotReady(t, "maria", 4)
	maria.reserve(maria.apply())
	applications := make([]string, 12)
	for n := range applications {
		applications[n] = maria.apply()
	}
	allowed := 0
	for _, got := range contest(t, api, len(applications), func(n int) reservation {
		row, ok, err := api.service.Reserve(t.Context(), maria.id, maria.robot, applications[n], fmt.Sprintf("robot-%d", n))
		return reservation{row, ok, err}
	}) {
		switch {
		case got.allowed && got.err == nil:
			allowed++
		case got.allowed || !errors.Is(got.err, contact.ErrDailyLimit):
			t.Errorf("a robot got allowed %t, %v", got.allowed, got.err)
		}
	}
	if allowed != 3 || maria.history("").Total != 4 {
		t.Errorf("%d were allowed into 3 places, and %d contacts were saved", allowed, maria.history("").Total)
	}
}

func TestRepeatedKeyAuthorizesOnlyOnce(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.robotReady(t, "maria", 10), api.robotReady(t, "joao", 10)
	applied := maria.apply()
	allowed, ids := 0, map[string]bool{}
	for _, got := range contest(t, api, 10, func(int) reservation {
		row, ok, err := api.service.Reserve(t.Context(), maria.id, maria.robot, applied, "same")
		return reservation{row, ok, err}
	}) {
		if got.err != nil {
			t.Error(got.err)
		}
		if got.allowed {
			allowed++
		}
		ids[got.row.ID] = true
	}
	if allowed != 1 || len(ids) != 1 {
		t.Errorf("%d calls were allowed, with %d contacts", allowed, len(ids))
	}
	if _, ok, err := api.service.Reserve(t.Context(), maria.id, maria.robot, strings.ToUpper(applied), "same"); ok || err != nil {
		t.Errorf("the id in capitals = allowed %t, %v", ok, err)
	}
	if _, ok, err := api.service.Reserve(t.Context(), maria.id, maria.robot, maria.apply(), "same"); ok || !errors.Is(err, contact.ErrKeyReused) {
		t.Errorf("the key in another application = allowed %t, %v", ok, err)
	}
	if _, ok, err := api.service.Reserve(t.Context(), joao.id, joao.robot, joao.apply(), "same"); !ok || err != nil {
		t.Errorf("the key in another account = allowed %t, %v", ok, err)
	}
}

func TestRevokingWaitsForNobodyToSlipThrough(t *testing.T) {
	api := newAPI(t)
	maria := api.robotReady(t, "maria", 10)
	before, after := maria.apply(), maria.apply()
	authorized := maria.reserve(before)

	// The revocation is not committed yet when the reservation starts.
	tx, err := api.pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(t.Context()) }()
	if _, err := tx.Exec(t.Context(), "UPDATE account SET contact_consent = false WHERE id = $1", maria.id); err != nil {
		t.Fatal(err)
	}
	late := make(chan reservation, 1)
	go func() {
		row, ok, err := api.service.Reserve(t.Context(), maria.id, maria.robot, after, "late")
		late <- reservation{row, ok, err}
	}()
	for waiting := false; !waiting && len(late) == 0; time.Sleep(5 * time.Millisecond) {
		if err := api.pool.QueryRow(t.Context(), `SELECT EXISTS (SELECT 1 FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock')`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := <-late; got.allowed || !errors.Is(got.err, contact.ErrNoConsent) {
		t.Errorf("the late reservation got allowed %t, %v", got.allowed, got.err)
	}
	maria.record(authorized, contact.Sent)
}

func TestOnlyASureFailureLetsTheRobotTryAgain(t *testing.T) {
	for result, frees := range map[contact.Result]bool{
		contact.Sent: false, contact.NotSent: true, contact.Failed: true, contact.Unknown: false,
	} {
		t.Run(string(result), func(t *testing.T) {
			maria := newAPI(t).robotReady(t, "maria", 1)
			applied, other := maria.apply(), maria.apply()
			maria.record(maria.reserve(applied), result)
			if frees {
				maria.reserve(applied)
				return
			}
			maria.wantRefused(applied, contact.ErrAlreadyContacted)
			maria.wantRefused(other, contact.ErrDailyLimit)
		})
	}
}

func TestResultIsRecordedOnce(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.robotReady(t, "maria", 10), api.robotReady(t, "joao", 10)
	id := maria.reserve(maria.apply())
	for _, wrong := range []string{"x", unknownID} {
		if _, err := api.service.Record(t.Context(), maria.id, maria.robot, wrong, contact.Sent); !errors.Is(err, contact.ErrNotFound) {
			t.Errorf("recording on %q = %v", wrong, err)
		}
	}
	if _, err := api.service.Record(t.Context(), joao.id, joao.robot, id, contact.Sent); !errors.Is(err, contact.ErrNotFound) {
		t.Errorf("another account recording = %v", err)
	}
	if _, err := api.service.Record(t.Context(), maria.id, maria.robot, id, "reservado"); err == nil {
		t.Error("a result that does not exist was recorded")
	}
	if got := maria.history("").Items[0]; got.Status != "reservado" {
		t.Fatalf("the refused results left %+v", got)
	}

	maria.record(id, contact.Unknown)
	recorded := maria.history("")
	maria.record(id, contact.Unknown)
	for _, other := range []contact.Result{contact.Sent, contact.NotSent, contact.Failed} {
		if _, err := api.service.Record(t.Context(), maria.id, maria.robot, id, other); !errors.Is(err, contact.ErrResultRecorded) {
			t.Errorf("changing unknown to %s = %v", other, err)
		}
	}
	if got := maria.history(""); got.Total != 1 || got.Items[0] != recorded.Items[0] {
		t.Errorf("repeating changed %+v to %+v", recorded, got)
	}
}

func TestRobotsDisagreeingLeaveOneResult(t *testing.T) {
	api := newAPI(t)
	maria := api.robotReady(t, "maria", 10)
	id := maria.reserve(maria.apply())
	results := []contact.Result{contact.Sent, contact.NotSent, contact.Failed, contact.Unknown}
	recorded := 0
	for _, err := range together(len(results), func(n int) error {
		_, err := api.service.Record(t.Context(), maria.id, maria.robot, id, results[n])
		return err
	}) {
		switch {
		case err == nil:
			recorded++
		case !errors.Is(err, contact.ErrResultRecorded):
			t.Error(err)
		}
	}
	if recorded != 1 {
		t.Errorf("%d different results were recorded", recorded)
	}
}

func TestDayFollowsTheAccountZone(t *testing.T) {
	api := newAPI(t)
	maria := api.robotReady(t, "maria", 1)
	// In this zone it is now between 12:00 and 13:00, so the day cannot turn while the test runs.
	name := fmt.Sprintf("Etc/GMT%+d", time.Now().UTC().Hour()-12)
	zone, err := time.LoadLocation(name)
	if err != nil {
		t.Fatal(err)
	}
	maria.set(`{"fuso":"` + name + `"}`)
	id := maria.reserve(maria.apply())
	midnight := contact.StartOfDay(time.Now(), zone)

	api.exec(t, "UPDATE recruiter_contact SET reserved_at = $2 WHERE id = $1", id, midnight)
	maria.wantRefused(maria.apply(), contact.ErrDailyLimit)
	api.exec(t, "UPDATE recruiter_contact SET reserved_at = $2 WHERE id = $1", id, midnight.Add(-time.Millisecond))
	maria.reserve(maria.apply())
}

func TestStartOfDaySurvivesClockChanges(t *testing.T) {
	for _, test := range []struct{ name, zone, now, start string }{
		{"common day", "America/Sao_Paulo", "2026-12-24T02:59:59Z", "2026-12-23T03:00:00Z"},
		{"midnight itself", "America/Sao_Paulo", "2026-12-24T03:00:00Z", "2026-12-24T03:00:00Z"},
		{"skipped midnight", "America/Santiago", "2026-09-06T15:00:00Z", "2026-09-06T04:00:00Z"},
		{"repeated midnight", "America/Havana", "2026-11-01T15:00:00Z", "2026-11-01T04:00:00Z"},
	} {
		t.Run(test.name, func(t *testing.T) {
			zone, err := time.LoadLocation(test.zone)
			if err != nil {
				t.Fatal(err)
			}
			now, err := time.Parse(time.RFC3339, test.now)
			if err != nil {
				t.Fatal(err)
			}
			if got := contact.StartOfDay(now, zone).UTC().Format(time.RFC3339); got != test.start {
				t.Errorf("the day starts at %s, want %s", got, test.start)
			}
		})
	}
}
