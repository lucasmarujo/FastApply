package calendar_test

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lucasmarujo/FastApply/backend/api/apitest"
	"github.com/lucasmarujo/FastApply/backend/internal/app"
	"github.com/lucasmarujo/FastApply/backend/internal/calendar"
	"github.com/lucasmarujo/FastApply/backend/internal/config"
	"github.com/lucasmarujo/FastApply/backend/internal/database/databasetest"
	"github.com/lucasmarujo/FastApply/backend/internal/google"
	"github.com/lucasmarujo/FastApply/backend/internal/servidor"
)

const (
	address  = "http://localhost:8080"
	portal   = "http://localhost:5173"
	path     = "/v1/google-calendar"
	saoPaulo = "America/Sao_Paulo"
)

// connection is what the portal reads.
type connection struct {
	State        string `json:"estado"`
	Sending      bool   `json:"enviarEntrevistas"`
	Reminder     int    `json:"lembrete"`
	Syncing      bool   `json:"sincronizando"`
	SyncedAt     *int64 `json:"sincronizadaEm"`
	CheckedAt    *int64 `json:"verificadaEm"`
	Pending      int    `json:"pendentes"`
	Refused      int    `json:"recusadas"`
	Failing      bool   `json:"googleComFalha"`
	CanReconnect bool   `json:"podeReligar"`
	Invites      bool   `json:"lerConvites"`
	Granted      bool   `json:"permissaoConvites"`
	Available    bool   `json:"convitesDisponiveis"`
}

type interview struct {
	ID        string `json:"id"`
	UpdatedAt int64  `json:"atualizadaEm"`
}

// testAPI is the whole API, with the fake Discord, the fake Google and a real database.
type testAPI struct {
	app     *app.App
	handler http.Handler
	pool    *pgxpool.Pool
	spec    *openapi3.T
	logs    *bytes.Buffer
	google  *google.Fake
}

func testConfig(key string) config.Config {
	sum := sha256.Sum256([]byte(key))
	return config.Config{
		PublicURL: &url.URL{Scheme: "http", Host: "localhost:8080"},
		PortalURL: &url.URL{Scheme: "http", Host: "localhost:5173"},
		Discord:   config.Discord{Fake: true},
		Google:    config.Google{Enabled: true, Fake: true, Invites: true, Key: sum[:]},
	}
}

func newAPI(t *testing.T) *testAPI {
	t.Helper()
	return newAPIOn(t, databasetest.New(t), testConfig("chave de teste"))
}

// newAPIOn starts another copy of the API, maybe with another configuration, on the same database.
func newAPIOn(t *testing.T, pool *pgxpool.Pool, cfg config.Config) *testAPI {
	t.Helper()
	api := &testAPI{pool: pool, spec: apitest.Load(t), logs: &bytes.Buffer{}}
	log := slog.New(slog.NewJSONHandler(&lockedWriter{w: api.logs}, &slog.HandlerOptions{Level: slog.LevelDebug}))
	api.app = app.New(cfg, pool, log)
	api.handler = servidor.Novo(log, api.app.Routes...).Handler
	api.google = api.app.FakeGoogle
	return api
}

// lockedWriter lets the passes that run in parallel write their logs.
type lockedWriter struct {
	mu sync.Mutex
	w  io.Writer
}

func (l *lockedWriter) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.w.Write(p)
}

// sync runs the background work until nothing is due, as the API does on its own.
func (a *testAPI) sync(t *testing.T) {
	t.Helper()
	for range 100 {
		if !a.app.Calendar.SyncDue(t.Context()) {
			return
		}
	}
	t.Fatal("the sync never ran out of work")
}

// syncHeld starts a sync whose next call of op waits, and returns once that call is waiting.
// finish lets the call go and waits for the sync to end.
func (a *testAPI) syncHeld(t *testing.T, op string) (finish func()) {
	t.Helper()
	arrived, release := a.google.Hold(op)
	t.Cleanup(release)
	done := make(chan struct{})
	go func() {
		defer close(done)
		a.app.Calendar.SyncDue(t.Context())
	}()
	waitFor(t, arrived, "the held call to Google never started")
	return func() {
		t.Helper()
		release()
		waitFor(t, done, "the sync never ended")
	}
}

func waitFor(t *testing.T, signal <-chan struct{}, failure string) {
	t.Helper()
	select {
	case <-signal:
	case <-time.After(10 * time.Second):
		t.Fatal(failure)
	}
}

// passTime ends the wait after a failure, as if its time had come.
func (a *testAPI) passTime(t *testing.T) {
	t.Helper()
	a.exec(t, `UPDATE google_connection SET retry_at = now() WHERE retry_at IS NOT NULL`)
}

// waitSeconds is how long the account waits before the next attempt, or -1 when it does not wait.
func (a *testAPI) waitSeconds(t *testing.T, accountID string) float64 {
	t.Helper()
	var seconds float64
	err := a.pool.QueryRow(t.Context(),
		`SELECT COALESCE(extract(epoch FROM retry_at - now()), -1)::float8 FROM google_connection WHERE account_id = $1`, accountID).Scan(&seconds)
	if err != nil {
		t.Fatal(err)
	}
	return seconds
}

// secondCopy is another API process on the same database and the same Google, with only its background sync.
// atOnce is how many accounts it syncs in parallel; 0 is the default.
func (a *testAPI) secondCopy(t *testing.T, atOnce int) *calendar.Calendar {
	t.Helper()
	cfg := testConfig("chave de teste")
	copied, err := calendar.New(calendar.Config{Client: a.google.Client(), Key: cfg.Google.Key, PortalURL: cfg.PortalURL, AccountsAtOnce: atOnce},
		a.pool, slog.New(slog.NewJSONHandler(&lockedWriter{w: a.logs}, nil)))
	if err != nil {
		t.Fatal(err)
	}
	return copied
}

// many schedules n interviews in the coming days straight in the database, faster than one request each.
// It goes before connecting, which publishes everything that has not ended.
func (p *person) many(n int) {
	p.t.Helper()
	application := p.apply("Lote", "Dev")
	p.api.exec(p.t, `INSERT INTO interview (account_id, application_id, idempotency_key, request_hash, title, starts_at, minutes, time_zone, updated_at)
		SELECT $1, $2, 'lote-' || n, '\x00', 'Conversa ' || n, date_trunc('minute', now()) + interval '2 days' + n * interval '1 hour', 30, $3, now()
		FROM generate_series(1, $4::integer) n`, p.id, application, saoPaulo, n)
}

func (a *testAPI) exec(t *testing.T, statement string, args ...any) {
	t.Helper()
	if _, err := a.pool.Exec(t.Context(), statement, args...); err != nil {
		t.Fatal(err)
	}
}

// person is one browser, with its own cookies.
type person struct {
	t   *testing.T
	api *testAPI
	jar *cookiejar.Jar
	id  string
}

func (a *testAPI) visitor(t *testing.T) *person {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	return &person{t: t, api: a, jar: jar}
}

func (a *testAPI) login(t *testing.T, username string) *person {
	t.Helper()
	p := a.visitor(t)
	start := p.do(http.MethodGet, "/v1/auth/discord", "")
	target, err := url.Parse(start.Header.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	query := url.Values{"code": {"falso:" + username}, "state": {target.Query().Get("state")}}
	if end := p.do(http.MethodGet, "/v1/auth/discord/callback?"+query.Encode(), ""); end.Header.Get("Location") != portal {
		t.Fatalf("login ended at %q", end.Header.Get("Location"))
	}
	account := want[struct {
		ID string `json:"id"`
	}](t, p.do(http.MethodGet, "/v1/account", ""), http.StatusOK)
	p.id = account.ID
	return p
}

// do keeps the cookies the way a browser does, and checks every documented response against the contract.
func (p *person) do(method, target, body string, headers ...string) *http.Response {
	p.t.Helper()
	request := httptest.NewRequestWithContext(p.t.Context(), method, address+target, strings.NewReader(body))
	for i := 0; i+1 < len(headers); i += 2 {
		request.Header.Set(headers[i], headers[i+1])
	}
	for _, cookie := range p.jar.Cookies(request.URL) {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	p.api.handler.ServeHTTP(recorder, request)
	response := recorder.Result()
	response.Request = request
	p.jar.SetCookies(request.URL, response.Cookies())
	if !strings.HasPrefix(target, "/v1/dev/") {
		apitest.CheckResponse(p.t, p.api.spec, response)
	}
	return response
}

func (p *person) connection() connection {
	p.t.Helper()
	return want[connection](p.t, p.do(http.MethodGet, path, ""), http.StatusOK)
}

// startConnecting opens the connect page and returns the state Google would carry back.
func (p *person) startConnecting() string {
	p.t.Helper()
	response := p.do(http.MethodGet, path+"/connect", "")
	if response.StatusCode != http.StatusFound {
		p.t.Fatalf("connect answered %d", response.StatusCode)
	}
	target, err := url.Parse(response.Header.Get("Location"))
	if err != nil {
		p.t.Fatal(err)
	}
	return target.Query().Get("state")
}

// comeBack is Google sending the person back, and returns the portal address they land on.
func (p *person) comeBack(params url.Values) string {
	p.t.Helper()
	response := p.do(http.MethodGet, path+"/callback?"+params.Encode(), "")
	if response.StatusCode != http.StatusFound {
		p.t.Fatalf("callback answered %d", response.StatusCode)
	}
	return response.Header.Get("Location")
}

// connect authorizes as one of the fake Google's accounts.
func (p *person) connect(account string) {
	p.t.Helper()
	state := p.startConnecting()
	if landed := p.comeBack(url.Values{"state": {state}, "code": {"falso-codigo:" + account}}); landed != portal+"/?google=conectada#integracoes" {
		p.t.Fatalf("connecting landed on %q", landed)
	}
}

var lastKey atomic.Int64

func newKey() string { return "key-" + strconv.FormatInt(lastKey.Add(1), 10) }

func (p *person) apply(company, role string) string {
	p.t.Helper()
	body := toJSON(p.t, map[string]string{"empresa": company, "cargo": role, "plataforma": "Lever"})
	created := want[struct {
		ID string `json:"id"`
	}](p.t, p.do(http.MethodPost, "/v1/applications", body, "Idempotency-Key", newKey()), http.StatusCreated)
	return created.ID
}

func (p *person) schedule(applicationID, title string, startsAt time.Time, minutes int, zone string) interview {
	p.t.Helper()
	body := toJSON(p.t, map[string]any{
		"candidaturaId": applicationID, "titulo": title, "inicio": startsAt.UnixMilli(), "minutos": minutes, "fuso": zone,
	})
	return want[interview](p.t, p.do(http.MethodPost, "/v1/interviews", body, "Idempotency-Key", newKey()), http.StatusCreated)
}

func (p *person) cancel(item interview, cancelled bool) interview {
	p.t.Helper()
	body := toJSON(p.t, map[string]any{"cancelada": cancelled, "atualizadaEm": item.UpdatedAt})
	return want[interview](p.t, p.do(http.MethodPatch, "/v1/interviews/"+item.ID+"/cancel", body), http.StatusOK)
}

func (p *person) reschedule(item interview, title string, startsAt time.Time, minutes int, zone string) interview {
	p.t.Helper()
	body := toJSON(p.t, map[string]any{"titulo": title, "inicio": startsAt.UnixMilli(), "minutos": minutes, "fuso": zone, "atualizadaEm": item.UpdatedAt})
	return want[interview](p.t, p.do(http.MethodPatch, "/v1/interviews/"+item.ID, body), http.StatusOK)
}

func (p *person) adjust(fields map[string]any) connection {
	p.t.Helper()
	return want[connection](p.t, p.do(http.MethodPatch, path, toJSON(p.t, fields)), http.StatusOK)
}

// event finds the event Google has for a summary, and fails when there is not exactly one.
func (a *testAPI) event(t *testing.T, account, summary string) google.FakeEvent {
	t.Helper()
	var found []google.FakeEvent
	for _, event := range a.google.Events(account) {
		if event.Summary == summary {
			found = append(found, event)
		}
	}
	if len(found) != 1 {
		t.Fatalf("Google has %d events %q", len(found), summary)
	}
	return found[0]
}

func toJSON(t *testing.T, value any) string {
	t.Helper()
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func want[T any](t *testing.T, response *http.Response, status int) T {
	t.Helper()
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != status {
		t.Fatalf("%s %s = %d, want %d: %s", response.Request.Method, response.Request.URL.Path, response.StatusCode, status, raw)
	}
	var value T
	if err := json.Unmarshal(raw, &value); err != nil {
		t.Fatal(err)
	}
	return value
}

// minute is a whole minute from now, so the instants match what the API keeps.
func minute(from time.Duration) time.Time {
	return time.Now().Add(from).Truncate(time.Minute)
}

func readAll(t *testing.T, response *http.Response) string {
	t.Helper()
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}
