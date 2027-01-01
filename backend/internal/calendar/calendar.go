// Package calendar keeps each person's interviews in a calendar of their own Google account.
package calendar

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"sync"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lucasmarujo/FastApply/backend/internal/cookie"
	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/google"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
	"github.com/lucasmarujo/FastApply/backend/internal/servidor"
)

const (
	path = "/v1/google-calendar"
	// CallbackPath is where Google sends the person back.
	CallbackPath = path + "/callback"
)

// The states of a connection, as the portal reads them.
const (
	stateUnavailable  = "indisponivel"
	stateDisconnected = "desconectada"
	stateConnected    = "conectada"
	stateReconnect    = "reconectar"
	stateNoCalendar   = "agenda_apagada"
)

// Guard only lets a request through with a live session, and says whose it is.
type Guard func(next func(w http.ResponseWriter, r *http.Request, accountID string)) http.Handler

// Visit lets a page through with or without a session, and says whose it is, or "".
type Visit func(next func(w http.ResponseWriter, r *http.Request, accountID string)) http.Handler

type Config struct {
	// Client is nil when the API runs without Google.
	Client    *google.Client
	Key       []byte
	PortalURL *url.URL
	// Secure is true when the API is served over HTTPS.
	Secure bool
	// AccountsAtOnce is how many accounts sync in parallel in this copy of the API; 0 means 4.
	AccountsAtOnce int
	// Invites lets people turn on the search for invites, which needs a permission Google may have to approve first.
	Invites bool
}

type Calendar struct {
	pool    *pgxpool.Pool
	queries *queries.Queries
	google  *google.Client
	sealer  *sealer
	portal  *url.URL
	cookies cookie.Jar
	log     *slog.Logger
	wake    chan struct{}
	// wakeCheck makes the check look for due accounts now.
	wakeCheck chan struct{}
	invites   bool
	// inviteKey makes the digests of the ignored invites.
	inviteKey []byte
	// atOnce is how many accounts sync in parallel.
	atOnce int32
	// life ends when Run stops; the passes the Sync button starts stop with it, and Run waits for them.
	life   context.Context
	end    context.CancelFunc
	passes sync.WaitGroup
	// mu guards stopped, so no pass joins passes once Run waits for them.
	mu      sync.Mutex
	stopped bool
}

func New(cfg Config, pool *pgxpool.Pool, log *slog.Logger) (*Calendar, error) {
	c := &Calendar{
		pool:      pool,
		queries:   queries.New(pool),
		google:    cfg.Client,
		portal:    cfg.PortalURL,
		cookies:   cookie.Jar{Secure: cfg.Secure},
		log:       log,
		wake:      make(chan struct{}, 1),
		wakeCheck: make(chan struct{}, 1),
		atOnce:    accountsAtOnce,
		invites:   cfg.Invites,
	}
	c.life, c.end = context.WithCancel(context.Background())
	if cfg.AccountsAtOnce > 0 {
		c.atOnce = int32(cfg.AccountsAtOnce)
	}
	if cfg.Client != nil {
		var err error
		if c.sealer, err = newSealer(cfg.Key); err != nil {
			return nil, err
		}
		mac := hmac.New(sha256.New, cfg.Key)
		mac.Write([]byte("fastapply: convites ignorados"))
		c.inviteKey = mac.Sum(nil)
	}
	return c, nil
}

func (c *Calendar) enabled() bool { return c.google != nil }

func (c *Calendar) Routes(guard Guard, visit Visit) []servidor.Route {
	return []servidor.Route{
		{Pattern: "GET " + path, Handler: guard(c.show)},
		{Pattern: "PATCH " + path, Handler: guard(c.adjust)},
		{Pattern: "POST " + path + "/sync", Handler: guard(c.syncNow)},
		{Pattern: "POST " + path + "/disconnect", Handler: guard(c.disconnect)},
		{Pattern: "POST " + path + "/reconnect", Handler: guard(c.reconnect)},
		{Pattern: "GET " + path + "/divergences", Handler: guard(c.divergences)},
		{Pattern: "GET " + invitesPath, Handler: guard(c.searchInvites)},
		{Pattern: "POST " + invitesPath + "/confirm", Handler: guard(c.confirmInvite)},
		{Pattern: "POST " + invitesPath + "/ignore", Handler: guard(c.ignoreInvite)},
		{Pattern: "GET " + invitesPath + "/connect", Handler: visit(c.connectInvites)},
		{Pattern: "GET " + path + "/connect", Handler: visit(c.connect)},
		{Pattern: "GET " + CallbackPath, Handler: visit(c.callback)},
	}
}

type response struct {
	State        string `json:"estado"`
	Sending      bool   `json:"enviarEntrevistas"`
	Reminder     int32  `json:"lembrete"`
	Syncing      bool   `json:"sincronizando"`
	SyncedAt     *int64 `json:"sincronizadaEm"`
	CheckedAt    *int64 `json:"verificadaEm"`
	Pending      int64  `json:"pendentes"`
	Refused      int64  `json:"recusadas"`
	Failing      bool   `json:"googleComFalha"`
	CanReconnect bool   `json:"podeReligar"`
	// Invites is the search being on; InvitesGranted, that turning it on needs no trip to Google.
	Invites          bool `json:"lerConvites"`
	InvitesGranted   bool `json:"permissaoConvites"`
	InvitesAvailable bool `json:"convitesDisponiveis"`
}

func (c *Calendar) show(w http.ResponseWriter, r *http.Request, accountID string) {
	answer, err := c.describe(r, accountID)
	if err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	request.WriteJSON(w, http.StatusOK, answer)
}

var (
	errUnavailable  = request.Refusal{Status: http.StatusServiceUnavailable, Code: problem.GoogleUnavailable, Detail: "O Google Agenda não está configurado neste FastApply."}
	errDisconnected = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "Conecte o Google Agenda antes."}
)

// adjust changes what is sent and how early the reminder rings. Every unfinished event follows the new reminder.
func (c *Calendar) adjust(w http.ResponseWriter, r *http.Request, accountID string) {
	if !c.enabled() {
		request.Fail(w, r, c.log, errUnavailable)
		return
	}
	body, ok := request.Body(w, r)
	if !ok {
		return
	}
	var wrong []problem.Field
	var params queries.SetGooglePreferencesParams
	if _, sent := body["enviarEntrevistas"]; sent {
		sending, ok := request.Read[bool](body, "enviarEntrevistas")
		if !ok {
			wrong = append(wrong, problem.Field{Name: "enviarEntrevistas", Message: "Use true para enviar ou false para pausar."})
		}
		params.Sending = &sending
	}
	if _, sent := body["lembrete"]; sent {
		reminder, ok := request.Read[int32](body, "lembrete")
		if !ok || !slices.Contains(reminderChoices, int(reminder)) {
			wrong = append(wrong, request.OneOf("lembrete", []string{"10", "30", "60"}))
		}
		params.Reminder = &reminder
	}
	if _, sent := body["lerConvites"]; sent {
		invites, ok := request.Read[bool](body, "lerConvites")
		if !ok {
			wrong = append(wrong, problem.Field{Name: "lerConvites", Message: "Use true para buscar convites ou false para parar."})
		}
		params.Invites = &invites
	}
	if len(wrong) == 0 && params.Sending == nil && params.Reminder == nil && params.Invites == nil {
		const message = "Envie enviarEntrevistas, lembrete, lerConvites, ou mais de um."
		for _, name := range []string{"enviarEntrevistas", "lembrete", "lerConvites"} {
			wrong = append(wrong, problem.Field{Name: name, Message: message})
		}
	}
	if len(wrong) > 0 {
		request.RefuseFields(w, wrong)
		return
	}
	turningOn := params.Invites != nil && *params.Invites
	if turningOn && !c.invites {
		request.Fail(w, r, c.log, errInvitesUnavailable)
		return
	}
	params.AccountID = accountID
	changed, err := c.queries.SetGooglePreferences(r.Context(), params)
	if err == nil && changed == 0 {
		var state response
		if state, err = c.describe(r, accountID); err == nil {
			err = errDisconnected
			if turningOn && state.State != stateDisconnected {
				err = errInvitesNotGranted
			}
		}
	}
	if err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	c.Wake()
	c.show(w, r, accountID)
}

// describe never says anything about the credential beyond whether a reconnect can use it.
func (c *Calendar) describe(r *http.Request, accountID string) (response, error) {
	answer := response{State: stateDisconnected, Sending: true, Reminder: 30}
	if !c.enabled() {
		answer.State = stateUnavailable
		return answer, nil
	}
	answer.InvitesAvailable = c.invites
	row, err := c.queries.GoogleState(r.Context(), accountID)
	if errors.Is(err, pgx.ErrNoRows) {
		return answer, nil
	}
	if err != nil {
		return answer, err
	}
	answer.Sending, answer.Reminder, answer.Syncing, answer.Failing = row.Sending, row.ReminderMinutes, row.Syncing, row.Failures > 0
	answer.Invites, answer.InvitesGranted = row.ReadingInvites && c.invites, row.InvitesGranted
	if row.SyncedAt != nil {
		at := row.SyncedAt.UnixMilli()
		answer.SyncedAt = &at
	}
	if row.CheckedAt != nil {
		at := row.CheckedAt.UnixMilli()
		answer.CheckedAt = &at
	}
	usable := row.Credential != nil && c.sealer.mine(row.Credential)
	switch {
	case !row.Connected:
		answer.CanReconnect, answer.Syncing = usable && row.Problem == nil, false
		return answer, nil
	case !usable || row.Problem != nil && *row.Problem == stateReconnect:
		answer.State = stateReconnect
	case row.Problem != nil:
		answer.State = *row.Problem
	default:
		answer.State = stateConnected
	}
	answer.Syncing = answer.Syncing && answer.State == stateConnected
	counts, err := c.queries.CountGoogleWork(r.Context(), queries.CountGoogleWorkParams{
		CalendarID: row.CalendarID, AccountID: accountID, Reminder: row.ReminderMinutes,
	})
	answer.Pending, answer.Refused = counts.Pending, counts.Refused
	return answer, err
}

// Wake makes the sync look for work now, instead of at its next round.
func (c *Calendar) Wake() {
	select {
	case c.wake <- struct{}{}:
	default:
	}
}
