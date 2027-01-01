package google

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// A call with no answer gives up at 10 s and counts as Google unavailable, so the sync waits and tries again.
func TestEveryCallGivesUpAfterTenSeconds(t *testing.T) {
	var limits []time.Duration
	client := NewClient("id", "segredo", &url.URL{Scheme: "http", Host: "localhost:8080"})
	client.http = &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		deadline, ok := r.Context().Deadline()
		if !ok {
			t.Errorf("%s %s has no time limit", r.Method, r.URL.Path)
		}
		limits = append(limits, time.Until(deadline))
		return nil, context.DeadlineExceeded
	})}

	_, refreshErr := client.Open(t.Context(), "credencial")
	session := &Session{client: client, token: "acesso"}
	calls := map[string]error{
		"refresh the token":   refreshErr,
		"create the calendar": func() error { _, err := session.CreateCalendar(t.Context(), "FastApply", ""); return err }(),
		"read the calendar":   session.CheckCalendar(t.Context(), "agenda"),
		"create the event":    session.InsertEvent(t.Context(), "agenda", map[string]any{"id": "abcde"}),
		"change the event":    session.UpdateEvent(t.Context(), "agenda", "abcde", map[string]any{}),
		"delete the event":    session.DeleteEvent(t.Context(), "agenda", "abcde"),
	}
	for op, err := range calls {
		if !errors.Is(err, ErrUnavailable) {
			t.Errorf("%s without an answer = %v, want ErrUnavailable", op, err)
		}
	}
	if len(limits) != len(calls) {
		t.Fatalf("%d calls reached Google, want %d", len(limits), len(calls))
	}
	for _, limit := range limits {
		if limit <= CallTimeout-time.Second || limit > CallTimeout {
			t.Errorf("a call may take %v, want 10s", limit)
		}
	}
}

// What only the person can fix, what to try again later, and what concerns one event alone.
func TestGoogleAnswersAreToldApart(t *testing.T) {
	for _, c := range []struct {
		status int
		reason string
		want   error
	}{
		{http.StatusTooManyRequests, "rateLimitExceeded", ErrUnavailable},
		{http.StatusInternalServerError, "backendError", ErrUnavailable},
		{http.StatusServiceUnavailable, "backendError", ErrUnavailable},
		{http.StatusForbidden, "rateLimitExceeded", ErrUnavailable},
		{http.StatusForbidden, "userRateLimitExceeded", ErrUnavailable},
		{http.StatusForbidden, "quotaExceeded", ErrUnavailable},
		{http.StatusForbidden, "accessNotConfigured", ErrUnavailable},
		{http.StatusForbidden, "", ErrUnavailable},
		{http.StatusForbidden, "forbidden", ErrForbidden},
		{http.StatusForbidden, "insufficientPermissions", ErrForbidden},
		{http.StatusForbidden, "requiredAccessLevel", ErrForbidden},
		{http.StatusForbidden, "forbiddenForNonOrganizer", ErrForbidden},
		{http.StatusBadRequest, "invalid", ErrRefused},
		{http.StatusNotFound, "notFound", ErrNotFound},
		{http.StatusGone, "deleted", ErrNotFound},
		{http.StatusConflict, "duplicate", ErrDuplicate},
	} {
		if got := classify(c.status, c.reason); !errors.Is(got, c.want) {
			t.Errorf("%d %s = %v, want %v", c.status, c.reason, got, c.want)
		}
	}
}

// invalid_grant is the person's credential, and only they can fix it; invalid_client is our configuration.
func TestOnlyInvalidGrantMeansTheAccessIsGone(t *testing.T) {
	for reason, want := range map[string]error{"invalid_grant": ErrRevoked, "invalid_client": ErrUnavailable, "server_error": ErrUnavailable} {
		client := NewClient("id", "segredo", &url.URL{Scheme: "http", Host: "localhost:8080"})
		client.http = &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			return answer(http.StatusBadRequest, `{"error":"`+reason+`"}`), nil
		})}
		if _, err := client.Open(t.Context(), "credencial"); !errors.Is(err, want) {
			t.Errorf("%s = %v, want %v", reason, err, want)
		}
	}
}

func answer(status int, body string) *http.Response {
	recorder := httptest.NewRecorder()
	recorder.Header().Set("Content-Type", "application/json")
	recorder.WriteHeader(status)
	_, _ = recorder.WriteString(body)
	return recorder.Result()
}

// A calendar id is never given twice, not even by a fake that restarted and forgot its calendars.
func TestTheFakeNeverGivesACalendarIDTwice(t *testing.T) {
	address := &url.URL{Scheme: "http", Host: "localhost:8080"}
	seen := map[string]bool{}
	for range 2 {
		fake := NewFake(address, address.JoinPath("/v1/google-calendar/callback"))
		refresh, err := fake.Client().Exchange(t.Context(), fakeCode+"ana", Scope)
		if err != nil {
			t.Fatal(err)
		}
		session, err := fake.Client().Open(t.Context(), refresh)
		if err != nil {
			t.Fatal(err)
		}
		id, err := session.CreateCalendar(t.Context(), "FastApply", "")
		if err != nil {
			t.Fatal(err)
		}
		if seen[id] {
			t.Errorf("the calendar id %s was given twice", id)
		}
		seen[id] = true
	}
}
