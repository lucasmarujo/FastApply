package contact

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

// Why a contact is not allowed, or its result not recorded.
var (
	ErrAutomationOff       = request.Refusal{Status: http.StatusConflict, Code: problem.AutomationOff, Detail: "O contato automático com recrutadores está desligado."}
	ErrNoConsent           = request.Refusal{Status: http.StatusConflict, Code: problem.NoConsent, Detail: "Falta o consentimento para escrever a recrutadores."}
	ErrDailyLimit          = request.Refusal{Status: http.StatusConflict, Code: problem.DailyLimit, Detail: "O limite de contatos de hoje foi atingido."}
	ErrAlreadyContacted    = request.Refusal{Status: http.StatusConflict, Code: problem.AlreadyContacted, Detail: "Esta candidatura já tem um contato enviado, em andamento ou de resultado desconhecido."}
	ErrKeyReused           = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "Este código de envio já foi usado em outra candidatura."}
	ErrApplicationNotFound = request.Refusal{Status: http.StatusNotFound, Code: problem.NotFound, Detail: "Esta candidatura não existe."}
	ErrNotFound            = request.Refusal{Status: http.StatusNotFound, Code: problem.NotFound, Detail: "Este contato não existe."}
	ErrResultRecorded      = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "Este contato já tem outro resultado."}
)

// Result is how an attempt ended. It never changes afterwards.
type Result string

const (
	Sent    Result = "enviado"
	NotSent Result = "nao_enviado"
	Failed  Result = "falha_confirmada"
	// Unknown may have been sent, so it keeps its place in the day and in the application.
	Unknown Result = "desconhecido"
)

// Reserve lets one e-mail out for this application. Only the call that gets allowed as true may send it.
// Repeating a key returns the first attempt with allowed false, because its e-mail may already have left: a robot sure
// that it sent nothing records NotSent and reserves again with a new key.
func (c *Contacts) Reserve(ctx context.Context, accountID, robotID, applicationID, key string) (row queries.FindContactRow, allowed bool, err error) {
	if !request.IsUUID(applicationID) {
		return row, false, ErrApplicationNotFound
	}
	err = pgx.BeginFunc(ctx, c.pool, func(tx pgx.Tx) error {
		q := c.queries.WithTx(tx)
		// Everything below runs one reservation at a time in each account.
		current, err := q.LockContactSettings(ctx, accountID)
		if err != nil {
			return err
		}
		first, err := q.FindContactByKey(ctx, queries.FindContactByKeyParams{AccountID: accountID, IdempotencyKey: key})
		if err == nil {
			row = queries.FindContactRow(first)
			if !strings.EqualFold(row.ApplicationID, applicationID) {
				return ErrKeyReused
			}
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		if !current.ContactAutomation {
			return ErrAutomationOff
		}
		if !current.ContactConsent {
			return ErrNoConsent
		}
		// An application only exists here after it was sent.
		owns, err := q.OwnsApplication(ctx, queries.OwnsApplicationParams{ID: applicationID, AccountID: accountID})
		if err != nil {
			return err
		}
		if !owns {
			return ErrApplicationNotFound
		}
		contacted, err := q.HasContact(ctx, applicationID)
		if err != nil {
			return err
		}
		if contacted {
			return ErrAlreadyContacted
		}
		zone, err := time.LoadLocation(current.TimeZone)
		if err != nil {
			return err
		}
		now := request.Now()
		used, err := q.CountContactsSince(ctx, queries.CountContactsSinceParams{AccountID: accountID, Since: startOfDay(now, zone)})
		if err != nil {
			return err
		}
		if used >= int64(current.ContactDailyLimit) {
			return ErrDailyLimit
		}
		created, err := q.ReserveContact(ctx, queries.ReserveContactParams{
			AccountID: accountID, RobotDeviceID: &robotID, ApplicationID: applicationID, IdempotencyKey: key, ReservedAt: now,
		})
		row, allowed = queries.FindContactRow(created), true
		return err
	})
	if err != nil {
		return queries.FindContactRow{}, false, err
	}
	return row, allowed, nil
}

// Record saves how a contact ended, and only for the robot that reserved it. Repeating the same result changes nothing.
func (c *Contacts) Record(ctx context.Context, accountID, robotID, contactID string, result Result) (queries.FindContactRow, error) {
	switch result {
	case Sent, NotSent, Failed, Unknown:
	default:
		return queries.FindContactRow{}, fmt.Errorf("unknown contact result %q", result)
	}
	if !request.IsUUID(contactID) {
		return queries.FindContactRow{}, ErrNotFound
	}
	recorded, err := c.queries.RecordContactResult(ctx, queries.RecordContactResultParams{
		ID: contactID, AccountID: accountID, RobotDeviceID: &robotID, Status: string(result), UpdatedAt: request.Now(),
	})
	if !errors.Is(err, pgx.ErrNoRows) {
		return queries.FindContactRow(recorded), err
	}
	row, err := c.queries.FindContact(ctx, queries.FindContactParams{ID: contactID, AccountID: accountID, RobotDeviceID: &robotID})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return queries.FindContactRow{}, ErrNotFound
	case err != nil:
		return queries.FindContactRow{}, err
	case row.Status != string(result):
		return queries.FindContactRow{}, ErrResultRecorded
	}
	return row, nil
}

// startOfDay is the first instant of the day in the zone, even when a clock change skips or repeats midnight.
func startOfDay(now time.Time, zone *time.Location) time.Time {
	year, month, day := now.In(zone).Date()
	start := time.Date(year, month, day, 0, 0, 0, 0, zone)
	if start.Day() != day {
		return start.Add(time.Hour)
	}
	if earlier := start.Add(-time.Hour); earlier.Day() == day {
		return earlier
	}
	return start
}
