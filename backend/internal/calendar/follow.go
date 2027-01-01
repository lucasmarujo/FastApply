package calendar

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/google"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

// FollowDue reads again one batch of the invites that became interviews, for each account that is due, and reports
// whether there were any. It reads each one by its id, and nothing else in the person's calendar.
func (c *Calendar) FollowDue(ctx context.Context) bool {
	if !c.enabled() || !c.invites || ctx.Err() != nil {
		return false
	}
	accounts, err := c.queries.DueGoogleInvites(ctx, queries.DueGoogleInvitesParams{KeyID: c.sealer.keyID, MaxAccounts: c.atOnce})
	if err != nil {
		if ctx.Err() == nil {
			c.log.ErrorContext(ctx, "o acompanhamento de convites não achou as contas", "erro", err.Error())
		}
		return false
	}
	var group sync.WaitGroup
	for _, accountID := range accounts {
		group.Go(func() { c.followAccount(ctx, accountID) })
	}
	group.Wait()
	return len(accounts) > 0
}

func (c *Calendar) followAccount(ctx context.Context, accountID string) {
	work := context.WithoutCancel(ctx)
	row, err := c.queries.ClaimGoogleInvites(work, queries.ClaimGoogleInvitesParams{AccountID: accountID, KeyID: c.sealer.keyID})
	if errors.Is(err, pgx.ErrNoRows) {
		return
	}
	if err != nil {
		c.log.ErrorContext(ctx, "o acompanhamento de convites não reservou a conta", "erro", err.Error())
		return
	}
	d := &reader{c, accountID, row.Credential, row.CalendarID}
	more, err := d.follow(ctx, work)
	switch {
	case errors.Is(err, errInvitesOff):
		return
	case err == nil && !more:
		err = c.queries.FinishGoogleInvites(work, queries.FinishGoogleInvitesParams{AccountID: accountID, Credential: row.Credential})
	case err == nil, errors.Is(err, errStopping):
		// The rest comes after other accounts had their turn, or in the next copy of the API.
		err = c.queries.GoogleInvitesBatchDone(work, queries.GoogleInvitesBatchDoneParams{AccountID: accountID, Credential: row.Credential})
	case errors.Is(err, google.ErrRevoked), errors.Is(err, google.ErrForbidden):
		c.log.InfoContext(ctx, "o acompanhamento de convites parou: o Google recusou o acesso")
		if err = d.explain(work, err); isRefusal(err) {
			return
		}
	default:
		c.log.WarnContext(ctx, "o acompanhamento de convites falhou", "erro", err.Error())
		err = c.queries.FailGoogleInvites(work, queries.FailGoogleInvitesParams{AccountID: accountID, Credential: row.Credential})
	}
	if err != nil {
		c.log.ErrorContext(ctx, "o acompanhamento de convites não foi salvo", "erro", err.Error())
	}
}

func isRefusal(err error) bool { return err == errReconnect || err == errInvitesNotGranted }

// follow stops between calls when stop ends; work outlives it, so the call in flight and its write finish.
func (d *reader) follow(stop, work context.Context) (more bool, err error) {
	items, err := d.c.queries.GoogleInvitesToFollow(work, queries.GoogleInvitesToFollowParams{
		AccountID: d.accountID, CalendarID: d.calendarID, MaxItems: checkBatch,
	})
	if err != nil || len(items) == 0 {
		return false, err
	}
	if stop.Err() != nil {
		return false, errStopping
	}
	session, err := d.open(work)
	if err != nil {
		return false, err
	}
	for _, item := range items {
		if stop.Err() != nil {
			return false, errStopping
		}
		if err := d.ready(work); err != nil {
			return false, err
		}
		invite, err := session.Invite(work, item.GoogleID)
		if errors.Is(err, google.ErrNotFound) {
			invite, err = google.Invite{Status: statusCancelled}, nil
		}
		if err != nil {
			return false, err
		}
		if err := d.apply(work, item, invite); err != nil {
			return false, err
		}
	}
	return len(items) == checkBatch, nil
}

// apply moves or cancels the interview when the invite changed since it was last seen. What the person edited in the
// FastApply stays until then, and so do the title and the other occurrences of the same event.
func (d *reader) apply(ctx context.Context, item queries.GoogleInvitesToFollowRow, invite google.Invite) error {
	cancelled := invite.Status == statusCancelled
	start, minutes := item.SeenStartsAt, item.SeenMinutes
	// An invite that became an all-day one says nothing about the time, so the interview keeps its own.
	if !cancelled && invite.Start.Time != nil && invite.End.Time != nil {
		start = *invite.Start.Time
		minutes = int32(min(max(invite.End.Time.Sub(start), shortestInvite), longestInvite) / time.Minute)
	}
	cancelling := cancelled && !item.SeenCancelled
	moved := !start.Equal(item.SeenStartsAt) || minutes != item.SeenMinutes
	return pgx.BeginFunc(ctx, d.c.pool, func(tx pgx.Tx) error {
		q := d.c.queries.WithTx(tx)
		if err := q.LockInterview(ctx, queries.LockInterviewParams{ID: item.InterviewID, AccountID: d.accountID}); err != nil {
			return err
		}
		seen, err := q.SeeGoogleInvite(ctx, queries.SeeGoogleInviteParams{
			StartsAt: start, Minutes: minutes, InterviewID: item.InterviewID, CalendarID: d.calendarID,
			OldStartsAt: item.SeenStartsAt, OldMinutes: item.SeenMinutes,
			Cancelled: cancelled, OldCancelled: item.SeenCancelled,
		})
		if err != nil || seen == 0 || !cancelling && !moved {
			return err
		}
		row, err := q.FindInterview(ctx, queries.FindInterviewParams{ID: item.InterviewID, AccountID: d.accountID})
		if err != nil || row.Cancelled {
			return err
		}
		at := request.NextUpdate(row.UpdatedAt)
		if cancelling {
			return q.CancelInterview(ctx, queries.CancelInterviewParams{ID: row.ID, AccountID: d.accountID, Cancelled: true, UpdatedAt: at})
		}
		return q.RescheduleInterview(ctx, queries.RescheduleInterviewParams{
			ID: row.ID, AccountID: d.accountID, Title: row.Title, StartsAt: start, Minutes: minutes,
			TimeZone: inviteZone(invite.Start.TimeZone, row.TimeZone), UpdatedAt: at,
		})
	})
}
