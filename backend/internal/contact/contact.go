// Package contact decides when the robot may e-mail a recruiter, and keeps what happened to each attempt.
// It never sees the e-mail, its address, the résumé or the Google credential.
package contact

import (
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
	"github.com/lucasmarujo/FastApply/backend/internal/servidor"
)

const (
	path         = "/v1/recruiter-contacts"
	defaultLimit = 20
)

// Guard only lets a request through with a live session, and says whose it is.
type Guard func(next func(w http.ResponseWriter, r *http.Request, accountID string)) http.Handler

// RobotGuard only lets a request through with the credential of a paired robot, and says which one and whose it is.
type RobotGuard func(next func(w http.ResponseWriter, r *http.Request, accountID, robotID string)) http.Handler

type Contacts struct {
	pool       *pgxpool.Pool
	queries    *queries.Queries
	guard      Guard
	robotGuard RobotGuard
	log        *slog.Logger
}

func New(pool *pgxpool.Pool, guard Guard, robotGuard RobotGuard, log *slog.Logger) *Contacts {
	return &Contacts{pool: pool, queries: queries.New(pool), guard: guard, robotGuard: robotGuard, log: log}
}

func (c *Contacts) Routes() []servidor.Route {
	return []servidor.Route{
		{Pattern: "GET " + path, Handler: c.guard(c.list)},
		{Pattern: "GET " + path + "/settings", Handler: c.guard(c.showSettings)},
		{Pattern: "PATCH " + path + "/settings", Handler: c.guard(c.changeSettings)},
		{Pattern: "POST " + robotPath, Handler: c.robotGuard(c.reserve)},
		{Pattern: "PUT " + robotPath + "/{id}/resultado", Handler: c.robotGuard(c.record)},
	}
}

type response struct {
	ID            string `json:"id"`
	ApplicationID string `json:"candidaturaId"`
	Status        string `json:"situacao"`
	ReservedAt    int64  `json:"reservadoEm"`
	UpdatedAt     int64  `json:"atualizadoEm"`
}

func (c *Contacts) list(w http.ResponseWriter, r *http.Request, accountID string) {
	query, ok := request.ParseQuery(w, r)
	if !ok {
		return
	}
	applicationID := query.Get("candidaturaId")
	if applicationID != "" && !request.IsUUID(applicationID) {
		query.Wrong = append(query.Wrong, problem.Field{Name: "candidaturaId", Message: "Envie o id de uma candidatura."})
	}
	page := query.Number("pagina", 1, request.MaxPage)
	limit := query.Number("limite", defaultLimit, request.MaxLimit)
	if len(query.Wrong) > 0 {
		request.Refuse(w, query.Wrong...)
		return
	}

	ctx := r.Context()
	var (
		total int64
		rows  []queries.ListContactsRow
	)
	// Both reads see the same moment of the database, so the page always agrees with the total.
	sameMoment := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	err := pgx.BeginTxFunc(ctx, c.pool, sameMoment, func(tx pgx.Tx) error {
		q := c.queries.WithTx(tx)
		var err error
		if total, err = q.CountContacts(ctx, queries.CountContactsParams{AccountID: accountID, ApplicationID: applicationID}); err != nil {
			return err
		}
		rows, err = q.ListContacts(ctx, queries.ListContactsParams{
			AccountID:     accountID,
			ApplicationID: applicationID,
			Skipped:       int32((page - 1) * limit),
			PageSize:      int32(limit),
		})
		return err
	})
	if err != nil {
		c.fail(w, r, err)
		return
	}
	items := make([]response, len(rows))
	for i, row := range rows {
		items[i] = response{
			ID:            row.ID,
			ApplicationID: row.ApplicationID,
			Status:        row.Status,
			ReservedAt:    row.ReservedAt.UnixMilli(),
			UpdatedAt:     row.UpdatedAt.UnixMilli(),
		}
	}
	request.WriteJSON(w, http.StatusOK, request.NewPage(items, page, limit, total))
}

func (c *Contacts) fail(w http.ResponseWriter, r *http.Request, err error) {
	request.Fail(w, r, c.log, err)
}
