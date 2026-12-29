// Package profile keeps each person's name, the role they look for and their base résumé, which is encrypted.
package profile

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/keyring"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
	"github.com/lucasmarujo/FastApply/backend/internal/servidor"
)

const (
	path      = "/v1/profile"
	maxName   = 200
	maxResume = 300_000
	// maxBody fits the longest résumé with every character escaped as two \uXXXX.
	maxBody = 4 << 20
)

var errStale = request.Refusal{
	Status: http.StatusConflict,
	Code:   problem.Conflict,
	Detail: "Seu perfil mudou depois que você abriu. Recarregue para ver como ele está.",
}

// Guard only lets a request through with a live session, and says whose it is.
type Guard func(next func(w http.ResponseWriter, r *http.Request, accountID string)) http.Handler

type Profiles struct {
	queries *queries.Queries
	keys    *keyring.Keyring
	guard   Guard
	log     *slog.Logger
}

func New(pool *pgxpool.Pool, keys *keyring.Keyring, guard Guard, log *slog.Logger) *Profiles {
	return &Profiles{queries: queries.New(pool), keys: keys, guard: guard, log: log}
}

func (p *Profiles) Routes() []servidor.Route {
	return []servidor.Route{
		{Pattern: "GET " + path, Handler: p.guard(p.show)},
		{Pattern: "PUT " + path, Handler: p.guard(p.save)},
	}
}

type profile struct {
	Name   string `json:"nome"`
	Role   string `json:"cargo"`
	Resume string `json:"curriculo"`
	// UpdatedAt is null only when the person never saved.
	UpdatedAt *int64 `json:"atualizadoEm"`
}

// owner ties the encrypted text to the account and to this field.
func owner(accountID string) string { return "base_resume:" + accountID }

func (p *Profiles) show(w http.ResponseWriter, r *http.Request, accountID string) {
	row, err := p.queries.FindBaseResume(r.Context(), accountID)
	if errors.Is(err, pgx.ErrNoRows) {
		request.WriteJSON(w, http.StatusOK, profile{})
		return
	}
	if err != nil {
		request.Fail(w, r, p.log, err)
		return
	}
	resume, err := p.keys.Open(owner(accountID), row.KeyID, row.SealedResume)
	if err != nil {
		request.Fail(w, r, p.log, err)
		return
	}
	request.WriteJSON(w, http.StatusOK, profile{row.Name, row.Role, resume, new(row.UpdatedAt.UnixMilli())})
}

// save replaces the whole profile, but only over the version the person was looking at.
func (p *Profiles) save(w http.ResponseWriter, r *http.Request, accountID string) {
	body, ok := request.BodyUpTo(w, r, maxBody)
	if !ok {
		return
	}
	input, wrong := read(body)
	if len(wrong) > 0 {
		request.RefuseFields(w, wrong)
		return
	}

	keyID, sealed := p.keys.Seal(owner(accountID), input.Resume)
	at := request.Now()
	var saved int64
	var err error
	if input.UpdatedAt == nil {
		saved, err = p.queries.CreateBaseResume(r.Context(), queries.CreateBaseResumeParams{
			AccountID: accountID, Name: input.Name, Role: input.Role, SealedResume: sealed, KeyID: keyID, UpdatedAt: at,
		})
	} else {
		seen := time.UnixMilli(*input.UpdatedAt)
		at = request.NextUpdate(seen)
		saved, err = p.queries.UpdateBaseResume(r.Context(), queries.UpdateBaseResumeParams{
			AccountID: accountID, Name: input.Name, Role: input.Role, SealedResume: sealed, KeyID: keyID, UpdatedAt: at, Seen: seen,
		})
	}
	if err == nil && saved == 0 {
		err = errStale
	}
	if err != nil {
		request.Fail(w, r, p.log, err)
		return
	}
	input.UpdatedAt = new(at.UnixMilli())
	request.WriteJSON(w, http.StatusOK, input)
}

// read needs every field, so that a forgotten one never erases what was saved.
func read(body request.Fields) (input profile, wrong []problem.Field) {
	line := func(field string) string {
		value, sent := request.Read[string](body, field)
		value, ok := request.Line(value, maxName)
		if !sent || !ok {
			wrong = append(wrong, problem.Field{Name: field, Message: fmt.Sprintf("Escreva um texto de até %d caracteres, em uma linha.", maxName)})
		}
		return value
	}
	input.Name, input.Role = line("nome"), line("cargo")

	resume, sent := request.Read[string](body, "curriculo")
	if !sent || utf8.RuneCountInString(resume) > maxResume {
		wrong = append(wrong, problem.Field{Name: "curriculo", Message: fmt.Sprintf("Envie um texto de até %d caracteres.", maxResume)})
	}
	input.Resume = resume

	if string(body["atualizadoEm"]) != "null" {
		seen, sent := request.Read[int64](body, "atualizadoEm")
		// Later than this is not a date the database holds.
		if latest := time.Date(9999, 1, 1, 0, 0, 0, 0, time.UTC).UnixMilli(); !sent || seen < 0 || seen > latest {
			wrong = append(wrong, problem.Field{Name: "atualizadoEm", Message: "Envie a data que veio no perfil, em milissegundos, ou null se ele nunca foi salvo."})
		}
		input.UpdatedAt = &seen
	}
	return input, wrong
}
