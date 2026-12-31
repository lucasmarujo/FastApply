package auth

import (
	"bufio"
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

const (
	// exportTimeout replaces the server's write timeout, which is too short for a large account.
	exportTimeout = 2 * time.Minute
	// maxExports leaves most of the pool, which may have only 4 connections, to the rest of the API.
	maxExports      = 2
	confirmation    = "APAGAR"
	auditEvery      = 24 * time.Hour
	auditSaveWithin = 2 * time.Second
)

// The closed list of ADR-0016, the same as in the audit_log table.
var (
	auditAccountDeleted = queries.RecordAuditParams{Event: "conta_apagada", Result: "concluido"}
	auditRobotPaired    = queries.RecordAuditParams{Event: "robo_pareado", Result: "concluido"}
	auditRobotRevoked   = queries.RecordAuditParams{Event: "robo_desconectado", Result: "concluido"}
	auditBlocked        = queries.RecordAuditParams{Event: "bloqueio_por_tentativas", Result: "bloqueado"}
)

// exportAccount streams everything the account has, as it was at one instant. A failure midway drops the connection,
// so a truncated file never looks complete.
func (a *Auth) exportAccount(w http.ResponseWriter, r *http.Request, accountID string) {
	if _, running := a.exporting.LoadOrStore(accountID, struct{}{}); running {
		refuseExport(w, "Você já está baixando os seus dados. Espere terminar para baixar de novo.")
		return
	}
	defer a.exporting.Delete(accountID)
	select {
	case a.exports <- struct{}{}:
		defer func() { <-a.exports }()
	default:
		refuseExport(w, "Há outras exportações em andamento. Tente de novo em instantes.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), exportTimeout)
	defer cancel()
	tx, err := a.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		a.fail(w, r, err)
		return
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()
	if _, err := tx.Exec(ctx, "SET LOCAL TIME ZONE 'UTC'"); err != nil {
		a.fail(w, r, err)
		return
	}
	if err := http.NewResponseController(w).SetWriteDeadline(time.Now().Add(exportTimeout)); err != nil {
		a.fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="fastapply-dados.json"`)
	if err := writeExport(ctx, a.queries.WithTx(tx), accountID, bufio.NewWriterSize(w, 32<<10)); err != nil {
		level := slog.LevelError
		if r.Context().Err() != nil { // the person gave up
			level = slog.LevelInfo
		}
		var network *net.OpError
		if errors.As(err, &network) {
			err = network.Err // the whole message has the person's IP
		}
		a.log.Log(r.Context(), level, "a exportação foi interrompida", "erro", err.Error())
		panic(http.ErrAbortHandler)
	}
}

func refuseExport(w http.ResponseWriter, detail string) {
	w.Header().Set("Retry-After", "10")
	problem.Write(w, http.StatusTooManyRequests, problem.TooManyRequests, detail)
}

// writeExport leaves the write errors to Flush, except in the rows, where they stop the reading.
func writeExport(ctx context.Context, q *queries.Queries, accountID string, out *bufio.Writer) error {
	before := "{"
	for _, section := range queries.ExportSections {
		_, _ = out.WriteString(before + `"` + section.Key + `":`)
		before = ","
		if !section.Single {
			_ = out.WriteByte('[')
		}
		rows := 0
		err := q.EachExported(ctx, section, accountID, func(row []byte) error {
			if rows++; rows > 1 {
				_ = out.WriteByte(',')
			}
			_, err := out.Write(row)
			return err
		})
		if err != nil {
			return err
		}
		if !section.Single {
			_ = out.WriteByte(']')
		} else if rows == 0 {
			_, _ = out.WriteString("null")
		}
	}
	_, _ = out.WriteString("}\n")
	return out.Flush()
}

// deleteAccount erases the account at once, with everything that hangs on it.
func (a *Auth) deleteAccount(w http.ResponseWriter, r *http.Request, accountID string) {
	var body request.Fields
	if r.ContentLength != 0 {
		var ok bool
		if body, ok = request.Body(w, r); !ok {
			return
		}
	}
	if word, _ := request.Read[string](body, "confirmacao"); word != confirmation {
		request.RefuseFields(w, []problem.Field{{Name: "confirmacao", Message: "Escreva " + confirmation + " para apagar a conta."}})
		return
	}
	err := pgx.BeginFunc(r.Context(), a.pool, func(tx pgx.Tx) error {
		q := a.queries.WithTx(tx)
		deleted, err := q.DeleteAccount(r.Context(), accountID)
		if err != nil || deleted == 0 {
			return err
		}
		return q.RecordAudit(r.Context(), auditAccountDeleted)
	})
	if err != nil {
		a.fail(w, r, err)
		return
	}
	a.cookies.Clear(w, sessionCookie)
	w.WriteHeader(http.StatusNoContent)
}

// recordBlock only logs a failure: the block already holds. The caller hanging up must not lose the record.
func (a *Auth) recordBlock(ctx context.Context) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), auditSaveWithin)
	defer cancel()
	if err := a.queries.RecordAudit(ctx, auditBlocked); err != nil {
		a.log.ErrorContext(ctx, "o bloqueio não entrou na auditoria", "erro", err.Error())
	}
}

// CleanAuditLog erases the records older than 90 days, now and once a day, until ctx ends.
func CleanAuditLog(ctx context.Context, pool *pgxpool.Pool, log *slog.Logger) {
	ticker := time.NewTicker(auditEvery)
	defer ticker.Stop()
	for {
		if err := queries.New(pool).PurgeAuditLog(ctx); err != nil && ctx.Err() == nil {
			log.ErrorContext(ctx, "a limpeza da auditoria falhou", "erro", err.Error())
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
