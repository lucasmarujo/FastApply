package calendar

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/google"
)

const (
	// batch is how many interviews one pass sends before other accounts get their turn.
	batch = 50
	// accountsAtOnce is how many accounts sync in parallel, in each copy of the API, unless the configuration says otherwise.
	accountsAtOnce = 4
	// roundEvery is how often the sync looks for work when nothing woke it.
	roundEvery = 5 * time.Second
	// roundsInARow stops a burst of work from keeping the loop from checking for shutdown.
	roundsInARow = 100

	calendarName        = "FastApply"
	calendarDescription = "Entrevistas marcadas no FastApply."
)

var (
	errLeaseLost    = errors.New("the connection changed during the sync")
	errCalendarGone = errors.New("the calendar is gone from Google")
	errStopping     = errors.New("the API is stopping")
)

// Run syncs the accounts with changes, and checks their events on the side, until ctx ends. Then it lets the calls in
// flight finish.
func (c *Calendar) Run(ctx context.Context) {
	if !c.enabled() {
		return
	}
	defer func() {
		c.mu.Lock()
		c.stopped = true
		c.mu.Unlock()
		c.end()
		c.passes.Wait()
	}()
	stopLife := context.AfterFunc(ctx, c.end)
	defer stopLife()
	// Apart from the sends, so reading many events never holds back a change the person made.
	var checks sync.WaitGroup
	defer checks.Wait()
	checks.Go(func() { c.runChecks(ctx) })
	ticker := time.NewTicker(roundEvery)
	defer ticker.Stop()
	for {
		for range roundsInARow {
			if !c.SyncDue(ctx) {
				break
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-c.wake:
		}
	}
}

// SyncDue runs one pass for each account with changes, a few at a time, and reports whether there were any.
func (c *Calendar) SyncDue(ctx context.Context) bool {
	if !c.enabled() || ctx.Err() != nil {
		return false
	}
	accounts, err := c.queries.DueGoogleAccounts(ctx, queries.DueGoogleAccountsParams{KeyID: c.sealer.keyID, MaxAccounts: c.atOnce})
	if err != nil {
		if ctx.Err() == nil {
			c.log.ErrorContext(ctx, "a sincronização não achou as contas", "erro", err.Error())
		}
		return false
	}
	var group sync.WaitGroup
	for _, accountID := range accounts {
		group.Go(func() { c.syncAccount(ctx, accountID, false) })
	}
	group.Wait()
	return len(accounts) > 0
}

// syncAccount runs one pass if nobody else holds the account. force is the person asking: it skips the wait
// after a failure and tries the events Google refused again.
func (c *Calendar) syncAccount(ctx context.Context, accountID string, force bool) {
	token := newToken()
	work := context.WithoutCancel(ctx)
	row, err := c.queries.ClaimGoogleConnection(work, queries.ClaimGoogleConnectionParams{
		Token: &token, AccountID: accountID, KeyID: c.sealer.keyID, Force: force,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return
	}
	if err != nil {
		c.log.ErrorContext(ctx, "a sincronização não reservou a conta", "erro", err.Error())
		return
	}
	p := &pass{c: c, stop: ctx, work: work, accountID: accountID, token: &token, seen: row.ChangeCount}
	defer func() {
		if err := c.queries.ReleaseGoogleLease(work, queries.ReleaseGoogleLeaseParams{AccountID: accountID, LeaseToken: &token}); err != nil {
			c.log.ErrorContext(ctx, "a sincronização não liberou a conta", "erro", err.Error())
		}
	}()
	p.end(p.run(row, force))
}

// pass is one sync of one account, by the holder of its lease.
type pass struct {
	c *Calendar
	// stop ends when the API is stopping: no new call to Google starts after it.
	stop context.Context
	// work outlives stop, so the call in flight and the writes after it finish.
	work      context.Context
	accountID string
	token     *string
	seen      int64
}

func (p *pass) run(row queries.ClaimGoogleConnectionRow, force bool) error {
	if p.stop.Err() != nil {
		return errStopping
	}
	refresh, err := p.c.sealer.open(p.accountID, row.Credential)
	if err != nil {
		return fmt.Errorf("%w: %w", google.ErrRevoked, err)
	}
	session, err := p.c.google.Open(p.work, refresh)
	if err != nil {
		return err
	}
	calendar, err := p.calendar(session, row)
	if err != nil {
		return err
	}
	items, err := p.c.queries.GoogleWork(p.work, queries.GoogleWorkParams{
		CalendarID: calendar.ID, AccountID: p.accountID, RetryRefused: force, Reminder: row.ReminderMinutes, MaxItems: batch,
	})
	if err != nil {
		return err
	}
	for _, item := range items {
		lease, err := p.renew()
		if err != nil {
			return err
		}
		if lease.CalendarID == nil || *lease.CalendarID != calendar.ID {
			return errLeaseLost
		}
		err = p.apply(session, calendar, item, int(lease.ReminderMinutes))
		if errors.Is(err, google.ErrRefused) {
			p.c.log.WarnContext(p.stop, "o Google recusou um evento", "erro", err.Error())
			version := item.UpdatedAt
			err = p.c.queries.RefuseGoogleEvent(p.work, queries.RefuseGoogleEventParams{Version: &version, InterviewID: item.ID, CalendarID: calendar.ID})
		}
		if err != nil {
			return err
		}
	}
	if len(items) == batch {
		// Still due: the next round continues after other accounts had their turn.
		return p.c.queries.GoogleBatchSent(p.work, queries.GoogleBatchSentParams{AccountID: p.accountID, Token: p.token})
	}
	counts, err := p.c.queries.CountGoogleWork(p.work, queries.CountGoogleWorkParams{
		CalendarID: &calendar.ID, AccountID: p.accountID, Reminder: row.ReminderMinutes,
	})
	if err != nil {
		return err
	}
	return p.c.queries.FinishGoogleSync(p.work, queries.FinishGoogleSyncParams{
		Seen: p.seen, Confirmed: counts.Refused == 0, AccountID: p.accountID, Token: p.token,
	})
}

// end records why a pass stopped. Only the person can fix a revoked credential or a deleted calendar; the rest is retried later.
func (p *pass) end(err error) {
	var problem string
	switch {
	case err == nil, errors.Is(err, errLeaseLost), errors.Is(err, errStopping):
		return
	case errors.Is(err, google.ErrRevoked):
		problem = stateReconnect
	case errors.Is(err, errCalendarGone):
		problem = stateNoCalendar
	default:
		p.c.log.WarnContext(p.stop, "a sincronização com o Google falhou", "erro", err.Error())
		if err := p.c.queries.FailGoogleSync(p.work, queries.FailGoogleSyncParams{Seen: p.seen, AccountID: p.accountID, Token: p.token}); err != nil {
			p.c.log.ErrorContext(p.stop, "a falha da sincronização não foi salva", "erro", err.Error())
		}
		return
	}
	p.c.log.InfoContext(p.stop, "a sincronização com o Google parou", "motivo", problem)
	if err := p.c.queries.MarkGoogleProblem(p.work, queries.MarkGoogleProblemParams{Problem: &problem, AccountID: p.accountID, Token: p.token}); err != nil {
		p.c.log.ErrorContext(p.stop, "o problema da conexão não foi salvo", "erro", err.Error())
	}
}

// ready comes right before every call to Google, so none starts after a pause, a disconnect or the stop signal.
func (p *pass) ready() error {
	_, err := p.renew()
	return err
}

// renew comes before every call to Google: it fails when the API is stopping or the connection changed.
func (p *pass) renew() (queries.RenewGoogleLeaseRow, error) {
	if p.stop.Err() != nil {
		return queries.RenewGoogleLeaseRow{}, errStopping
	}
	lease, err := p.c.queries.RenewGoogleLease(p.work, queries.RenewGoogleLeaseParams{AccountID: p.accountID, LeaseToken: p.token})
	if errors.Is(err, pgx.ErrNoRows) {
		return lease, errLeaseLost
	}
	return lease, err
}

// calendar returns the one in use. When the person allowed a new one, it first looks for one the account
// already had, in case they came back to a Google account they used before.
func (p *pass) calendar(session *google.Session, row queries.ClaimGoogleConnectionRow) (queries.GoogleCalendarsRow, error) {
	known, err := p.c.queries.GoogleCalendars(p.work, queries.GoogleCalendarsParams{AccountID: p.accountID, Current: row.CalendarID})
	if err != nil {
		return queries.GoogleCalendarsRow{}, err
	}
	if !row.MayCreateCalendar {
		if row.CalendarID == nil || len(known) == 0 || known[0].ID != *row.CalendarID {
			return queries.GoogleCalendarsRow{}, errCalendarGone
		}
		return known[0], nil
	}
	for _, calendar := range known {
		if _, err := p.renew(); err != nil {
			return calendar, err
		}
		err := session.CheckCalendar(p.work, calendar.GoogleID)
		if errors.Is(err, google.ErrNotFound) || errors.Is(err, google.ErrForbidden) {
			continue // deleted, or in another Google account
		}
		if err != nil {
			return calendar, err
		}
		return calendar, p.use(calendar)
	}
	if _, err := p.renew(); err != nil {
		return queries.GoogleCalendarsRow{}, err
	}
	googleID, err := session.CreateCalendar(p.work, calendarName, calendarDescription)
	if err != nil {
		return queries.GoogleCalendarsRow{}, err
	}
	// Kept even if the lease was lost meanwhile, so this calendar is found again instead of made twice.
	id, err := p.c.queries.AddGoogleCalendar(p.work, queries.AddGoogleCalendarParams{AccountID: p.accountID, GoogleID: googleID})
	if err != nil {
		return queries.GoogleCalendarsRow{}, err
	}
	calendar := queries.GoogleCalendarsRow{ID: id, GoogleID: googleID}
	return calendar, p.use(calendar)
}

func (p *pass) use(calendar queries.GoogleCalendarsRow) error {
	changed, err := p.c.queries.UseGoogleCalendar(p.work, queries.UseGoogleCalendarParams{CalendarID: &calendar.ID, AccountID: p.accountID, Token: p.token})
	if err == nil && changed == 0 {
		return errLeaseLost
	}
	return err
}

// apply makes the event in this calendar match the interview.
func (p *pass) apply(session *google.Session, calendar queries.GoogleCalendarsRow, item queries.GoogleWorkRow, reminder int) error {
	if item.Cancelled {
		return p.remove(session, calendar, item)
	}
	return p.put(session, calendar, item, reminder)
}

func (p *pass) remove(session *google.Session, calendar queries.GoogleCalendarsRow, item queries.GoogleWorkRow) error {
	if err := p.ready(); err != nil {
		return err
	}
	err := session.DeleteEvent(p.work, calendar.GoogleID, eventID(item.ID, deref(item.Generation)))
	if errors.Is(err, google.ErrNotFound) || errors.Is(err, google.ErrForbidden) {
		err = p.checkCalendar(session, calendar) // the event was already gone, unless the whole calendar is
	}
	if err != nil {
		return err
	}
	version := item.UpdatedAt
	return p.c.queries.NextGoogleGeneration(p.work, queries.NextGoogleGenerationParams{
		Present: false, Version: &version, InterviewID: item.ID, CalendarID: calendar.ID,
	})
}

// put reads the event before changing it, and never restores a deleted one: it gets a new id instead.
// Its row is written before the first call, so a lost answer is read back instead of made twice.
func (p *pass) put(session *google.Session, calendar queries.GoogleCalendarsRow, item queries.GoogleWorkRow, reminder int) error {
	generation, mayExist := deref(item.Generation), item.Present != nil && *item.Present
	if !mayExist {
		err := p.c.queries.StartGoogleEvent(p.work, queries.StartGoogleEventParams{InterviewID: item.ID, CalendarID: calendar.ID, AccountID: p.accountID})
		if err != nil {
			return err
		}
	}
	fields := eventFields(item, reminder, time.Now())
	for range 3 {
		id, neverPublished := eventID(item.ID, generation), false
		if !mayExist {
			if err := p.ready(); err != nil {
				return err
			}
			event := replaced(map[string]any{"id": id}, fields)
			err := session.InsertEvent(p.work, calendar.GoogleID, event)
			switch {
			case err == nil:
				return p.sent(calendar, item, reminder)
			case errors.Is(err, google.ErrDuplicate):
				mayExist = true // an earlier answer was lost, or the id belongs to a deleted event
				continue
			case errors.Is(err, google.ErrNotFound):
				if err := p.checkCalendar(session, calendar); err != nil {
					return err
				}
				return err
			case !errors.Is(err, google.ErrForbidden):
				return err
			}
			// Forbidden for this id alone: it goes to a new one, below, once the calendar is known to be reachable.
		} else {
			if err := p.ready(); err != nil {
				return err
			}
			current, err := session.GetEvent(p.work, calendar.GoogleID, id)
			if err == nil && current["status"] != "cancelled" {
				if err := p.ready(); err != nil {
					return err
				}
				err = session.UpdateEvent(p.work, calendar.GoogleID, id, replaced(current, fields))
				if err == nil {
					return p.sent(calendar, item, reminder)
				}
			} else if err == nil {
				err = google.ErrNotFound // deleted in Google
			}
			if !errors.Is(err, google.ErrNotFound) && !errors.Is(err, google.ErrForbidden) {
				return err
			}
			neverPublished = errors.Is(err, google.ErrNotFound) && item.SentVersion == nil
		}
		if err := p.checkCalendar(session, calendar); err != nil {
			return err
		}
		present := !neverPublished || !ended(item, time.Now())
		if err := p.c.queries.NextGoogleGeneration(p.work, queries.NextGoogleGenerationParams{
			Present: present, InterviewID: item.ID, CalendarID: calendar.ID,
		}); err != nil || !present {
			return err
		}
		generation, mayExist = generation+1, false
	}
	return fmt.Errorf("%w: the event ids kept being taken", google.ErrUnavailable)
}

func ended(item queries.GoogleWorkRow, now time.Time) bool {
	return !item.StartsAt.Add(time.Duration(item.Minutes) * time.Minute).After(now)
}

func (p *pass) sent(calendar queries.GoogleCalendarsRow, item queries.GoogleWorkRow, reminder int) error {
	version, minutes := item.UpdatedAt, int32(reminder)
	return p.c.queries.SentGoogleEvent(p.work, queries.SentGoogleEventParams{
		Version: &version, Reminder: &minutes, InterviewID: item.ID, CalendarID: calendar.ID,
	})
}

// checkCalendar tells a missing event from a missing calendar.
func (p *pass) checkCalendar(session *google.Session, calendar queries.GoogleCalendarsRow) error {
	if err := p.ready(); err != nil {
		return err
	}
	err := session.CheckCalendar(p.work, calendar.GoogleID)
	switch {
	case errors.Is(err, google.ErrNotFound):
		return errCalendarGone
	case errors.Is(err, google.ErrForbidden):
		return fmt.Errorf("%w: %w", google.ErrRevoked, err)
	}
	return err
}

func deref[T any](value *T) T {
	var zero T
	if value == nil {
		return zero
	}
	return *value
}

func newToken() string {
	var raw [16]byte
	_, _ = rand.Read(raw[:])
	raw[6] = raw[6]&0x0f | 0x40
	raw[8] = raw[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", raw[0:4], raw[4:6], raw[6:8], raw[8:10], raw[10:16])
}
