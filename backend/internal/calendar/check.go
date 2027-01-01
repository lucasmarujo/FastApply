package calendar

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/google"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

const (
	// checkBatch is how many events one check reads before other accounts get their turn. Even with every call
	// slow, a batch ends before ClaimGoogleCheck lets another copy of the API in.
	checkBatch = 25
	// checkRoundEvery is how often the check looks for accounts that are due. Each account is due every 15 minutes.
	checkRoundEvery = 30 * time.Second
)

// How an event in Google differs from what was sent, as the portal reads it.
const (
	divergenceTime    = "horario_alterado"
	divergenceRemoved = "removido"
)

var errCheckOver = errors.New("the connection changed during the check")

// runChecks reads back from Google the events that were sent, and the invites that became interviews, until ctx ends.
func (c *Calendar) runChecks(ctx context.Context) {
	ticker := time.NewTicker(checkRoundEvery)
	defer ticker.Stop()
	for {
		for range roundsInARow {
			checked, followed := c.CheckDue(ctx), c.FollowDue(ctx)
			if !checked && !followed {
				break
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-c.wakeCheck:
		}
	}
}

// wakeChecks makes the check look for due accounts now, instead of at its next round.
func (c *Calendar) wakeChecks() {
	select {
	case c.wakeCheck <- struct{}{}:
	default:
	}
}

// CheckDue reads one batch of events for each account that is due, a few at a time, and reports whether there were any.
func (c *Calendar) CheckDue(ctx context.Context) bool {
	if !c.enabled() || ctx.Err() != nil {
		return false
	}
	accounts, err := c.queries.DueGoogleChecks(ctx, queries.DueGoogleChecksParams{KeyID: c.sealer.keyID, MaxAccounts: c.atOnce})
	if err != nil {
		if ctx.Err() == nil {
			c.log.ErrorContext(ctx, "a verificação não achou as contas", "erro", err.Error())
		}
		return false
	}
	var group sync.WaitGroup
	for _, accountID := range accounts {
		group.Go(func() { c.checkAccount(ctx, accountID) })
	}
	group.Wait()
	return len(accounts) > 0
}

func (c *Calendar) checkAccount(ctx context.Context, accountID string) {
	work := context.WithoutCancel(ctx)
	row, err := c.queries.ClaimGoogleCheck(work, queries.ClaimGoogleCheckParams{AccountID: accountID, KeyID: c.sealer.keyID})
	if errors.Is(err, pgx.ErrNoRows) {
		return
	}
	if err != nil {
		c.log.ErrorContext(ctx, "a verificação não reservou a conta", "erro", err.Error())
		return
	}
	k := &check{c: c, stop: ctx, work: work, accountID: accountID, row: row}
	k.end(k.run())
}

// check is one batch of one account. It only reads from Google, and it never changes an interview.
//
// It holds no lease, so a send may happen at the same time. SaveGoogleCheck drops what was read if so.
type check struct {
	c *Calendar
	// stop ends when the API is stopping: no new call to Google starts after it.
	stop context.Context
	// work outlives stop, so the call in flight and the writes after it finish.
	work      context.Context
	accountID string
	row       queries.ClaimGoogleCheckRow
}

func (k *check) run() error {
	refresh, err := k.c.sealer.open(k.accountID, k.row.Credential)
	if err != nil {
		return fmt.Errorf("%w: %w", google.ErrRevoked, err)
	}
	items, err := k.c.queries.GoogleEventsToCheck(k.work, queries.GoogleEventsToCheckParams{
		AccountID: k.accountID, CalendarID: k.row.CalendarID, MaxItems: checkBatch,
	})
	if err != nil {
		return err
	}
	if len(items) > 0 {
		if err := k.ready(); err != nil {
			return err
		}
		session, err := k.c.google.Open(k.work, refresh)
		if err != nil {
			return err
		}
		for _, item := range items {
			if err := k.compare(session, item); err != nil {
				return err
			}
		}
	}
	if len(items) == checkBatch {
		return k.c.queries.GoogleCheckBatchDone(k.work, queries.GoogleCheckBatchDoneParams{AccountID: k.accountID, Credential: k.row.Credential})
	}
	return k.c.queries.FinishGoogleCheck(k.work, queries.FinishGoogleCheckParams{
		AccountID: k.accountID, Credential: k.row.Credential, CalendarID: &k.row.CalendarID,
	})
}

// compare asks Google for this event alone, by the id the FastApply gave it, so nothing else in the account is read.
func (k *check) compare(session *google.Session, item queries.GoogleEventsToCheckRow) error {
	if err := k.ready(); err != nil {
		return err
	}
	event, err := session.GetEvent(k.work, k.row.GoogleID, eventID(item.InterviewID, item.Generation))
	result := queries.SaveGoogleCheckParams{
		InterviewID: item.InterviewID, CalendarID: k.row.CalendarID, Generation: item.Generation, Version: item.Version,
	}
	switch {
	case errors.Is(err, google.ErrNotFound), errors.Is(err, google.ErrForbidden):
		if err := k.checkCalendar(session); err != nil {
			return err
		}
		result.Divergence = new(divergenceRemoved)
	case err != nil:
		return err
	case event["status"] == "cancelled":
		result.Divergence = new(divergenceRemoved)
	default:
		start, startOK := eventTime(event["start"])
		end, endOK := eventTime(event["end"])
		if !startOK || !endOK {
			return fmt.Errorf("%w: read the event: no time in the answer", google.ErrUnavailable)
		}
		sentEnd := item.StartsAt.Add(time.Duration(item.Minutes) * time.Minute)
		if !sameMinute(start, item.StartsAt) || !sameMinute(end, sentEnd) {
			result.Divergence, result.StartsAt, result.EndsAt = new(divergenceTime), start, end
		}
	}
	return k.c.queries.SaveGoogleCheck(k.work, result)
}

// checkCalendar tells a missing event from a missing calendar.
func (k *check) checkCalendar(session *google.Session) error {
	if err := k.ready(); err != nil {
		return err
	}
	err := session.CheckCalendar(k.work, k.row.GoogleID)
	switch {
	case errors.Is(err, google.ErrNotFound):
		return errCalendarGone
	case errors.Is(err, google.ErrForbidden):
		return fmt.Errorf("%w: %w", google.ErrRevoked, err)
	}
	return err
}

// ready comes right before every call to Google, so none starts after a pause, a disconnect or the stop signal.
func (k *check) ready() error {
	if k.stop.Err() != nil {
		return errStopping
	}
	may, err := k.c.queries.MayCheckGoogle(k.work, queries.MayCheckGoogleParams{
		AccountID: k.accountID, Credential: k.row.Credential, CalendarID: &k.row.CalendarID,
	})
	if err == nil && !may {
		return errCheckOver
	}
	return err
}

// end records why a check stopped. What only the person can fix shows in the connection; the rest is retried later
// and never shows, because the interviews in Google are still fine.
func (k *check) end(err error) {
	var problem string
	switch {
	case err == nil, errors.Is(err, errCheckOver):
		return
	case errors.Is(err, errStopping):
		// Not a failure: the next copy of the API goes on from here.
		if err := k.c.queries.GoogleCheckBatchDone(k.work, queries.GoogleCheckBatchDoneParams{AccountID: k.accountID, Credential: k.row.Credential}); err != nil {
			k.c.log.ErrorContext(k.stop, "a verificação não liberou a conta", "erro", err.Error())
		}
		return
	case errors.Is(err, google.ErrRevoked):
		problem = stateReconnect
	case errors.Is(err, errCalendarGone):
		problem = stateNoCalendar
	default:
		k.c.log.WarnContext(k.stop, "a verificação dos eventos no Google falhou", "erro", err.Error())
		if err := k.c.queries.FailGoogleCheck(k.work, queries.FailGoogleCheckParams{AccountID: k.accountID, Credential: k.row.Credential}); err != nil {
			k.c.log.ErrorContext(k.stop, "a falha da verificação não foi salva", "erro", err.Error())
		}
		return
	}
	k.c.log.InfoContext(k.stop, "a verificação dos eventos no Google parou", "motivo", problem)
	err = k.c.queries.MarkGoogleCheckProblem(k.work, queries.MarkGoogleCheckProblemParams{
		Problem: &problem, AccountID: k.accountID, Credential: k.row.Credential, CalendarID: &k.row.CalendarID,
	})
	if err != nil {
		k.c.log.ErrorContext(k.stop, "o problema da conexão não foi salvo", "erro", err.Error())
	}
}

// eventTime reads one edge of an event. An all-day event has a date and no time, so at is nil.
func eventTime(edge any) (at *time.Time, ok bool) {
	fields, _ := edge.(map[string]any)
	if date, _ := fields["date"].(string); date != "" {
		return nil, true
	}
	text, _ := fields["dateTime"].(string)
	parsed, err := time.Parse(time.RFC3339, text)
	if err != nil {
		return nil, false
	}
	return &parsed, true
}

// sameMinute ignores the seconds, which the person cannot set in Google.
func sameMinute(got *time.Time, sent time.Time) bool {
	return got != nil && got.Truncate(time.Minute).Equal(sent.Truncate(time.Minute))
}

type period struct {
	StartsAt int64 `json:"inicio"`
	EndsAt   int64 `json:"fim"`
}

type divergence struct {
	InterviewID string `json:"entrevistaId"`
	Kind        string `json:"tipo"`
	FastApply   period `json:"horarioFastApply"`
	// Google is null when the event was removed or became an all-day one.
	Google     *period `json:"horarioGoogle"`
	DetectedAt int64   `json:"detectadaEm"`
}

// divergences lists the coming interviews whose event the person changed or removed in Google.
func (c *Calendar) divergences(w http.ResponseWriter, r *http.Request, accountID string) {
	rows, err := c.queries.GoogleDivergences(r.Context(), accountID)
	if err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	items := make([]divergence, len(rows))
	for n, row := range rows {
		items[n] = divergence{
			InterviewID: row.InterviewID,
			Kind:        row.Divergence,
			FastApply:   period{row.StartsAt.UnixMilli(), row.StartsAt.Add(time.Duration(row.Minutes) * time.Minute).UnixMilli()},
			DetectedAt:  row.DivergedAt.UnixMilli(),
		}
		if row.GoogleStartsAt != nil && row.GoogleEndsAt != nil {
			items[n].Google = &period{row.GoogleStartsAt.UnixMilli(), row.GoogleEndsAt.UnixMilli()}
		}
	}
	request.WriteJSON(w, http.StatusOK, items)
}
