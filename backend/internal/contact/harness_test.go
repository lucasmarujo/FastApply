package contact_test

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lucasmarujo/FastApply/backend/api/apitest"
	"github.com/lucasmarujo/FastApply/backend/internal/app"
	"github.com/lucasmarujo/FastApply/backend/internal/config"
	"github.com/lucasmarujo/FastApply/backend/internal/contact"
	"github.com/lucasmarujo/FastApply/backend/internal/database/databasetest"
	"github.com/lucasmarujo/FastApply/backend/internal/servidor"
)

const (
	path         = "/v1/recruiter-contacts"
	settingsPath = path + "/settings"
)

type settings struct {
	Automation bool   `json:"automacao"`
	Consent    bool   `json:"consentimento"`
	DailyLimit int    `json:"limiteDiario"`
	TimeZone   string `json:"fuso"`
}

type item struct {
	ID            string `json:"id"`
	ApplicationID string `json:"candidaturaId"`
	Status        string `json:"situacao"`
	ReservedAt    int64  `json:"reservadoEm"`
	UpdatedAt     int64  `json:"atualizadoEm"`
}

type page struct {
	Items      []item `json:"dados"`
	Count      int    `json:"quantidade"`
	Total      int    `json:"total"`
	TotalPages int    `json:"totalPaginas"`
}

// testAPI is the whole API, with the fake Discord and a real database, and the service the robot will use.
type testAPI struct {
	handler http.Handler
	pool    *pgxpool.Pool
	spec    *openapi3.T
	service *contact.Contacts
}

func newAPI(t *testing.T) *testAPI {
	t.Helper()
	cfg := config.Config{
		PublicURL: &url.URL{Scheme: "http", Host: "localhost:8080"},
		PortalURL: &url.URL{Scheme: "http", Host: "localhost:5173"},
		Discord:   config.Discord{Fake: true},
	}
	log := slog.New(slog.DiscardHandler)
	pool := databasetest.New(t)
	return &testAPI{
		handler: servidor.Novo(log, app.Routes(cfg, pool, log)...).Handler,
		pool:    pool,
		spec:    apitest.Load(t),
		service: contact.New(pool, nil, nil, log),
	}
}

func (a *testAPI) exec(t *testing.T, statement string, args ...any) {
	t.Helper()
	if _, err := a.pool.Exec(t.Context(), statement, args...); err != nil {
		t.Fatal(err)
	}
}

// person makes requests with their own session.
type person struct {
	t       *testing.T
	api     *testAPI
	cookies []*http.Cookie
	id      string
	// robot is the id of the robot this person paired, and credential is what it sends.
	robot, credential string
}

func (a *testAPI) login(t *testing.T, username string) *person {
	t.Helper()
	p := &person{t: t, api: a}
	start := p.do(http.MethodGet, "/v1/auth/discord", "")
	target, err := url.Parse(start.Header.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	p.cookies = start.Cookies()
	query := url.Values{"code": {"falso:" + username}, "state": {target.Query().Get("state")}}
	end := p.do(http.MethodGet, "/v1/auth/discord/callback?"+query.Encode(), "")
	p.cookies = slices.DeleteFunc(end.Cookies(), func(cookie *http.Cookie) bool { return cookie.MaxAge < 0 })
	p.id = want[struct {
		ID string `json:"id"`
	}](t, p.do(http.MethodGet, "/v1/account", ""), http.StatusOK).ID
	p.robot, p.credential = p.pair()
	return p
}

// pair connects one more robot to the account.
func (p *person) pair() (id, credential string) {
	p.t.Helper()
	code := want[struct {
		Code string `json:"codigo"`
	}](p.t, p.do(http.MethodPost, "/v1/robot-devices/pairing-codes", ""), http.StatusCreated).Code
	paired := want[struct {
		ID         string `json:"id"`
		Credential string `json:"credencial"`
	}](p.t, p.do(http.MethodPost, "/v1/robo/pareamento", `{"codigo":"`+code+`","nome":"Notebook"}`), http.StatusCreated)
	return paired.ID, paired.Credential
}

// robotReady is a person whose robot may contact recruiters, up to limit a day.
func (a *testAPI) robotReady(t *testing.T, username string, limit int) *person {
	t.Helper()
	p := a.login(t, username)
	p.set(`{"automacao":true,"consentimento":true,"limiteDiario":` + strconv.Itoa(limit) + `}`)
	return p
}

// do checks every response against the contract.
func (p *person) do(method, target, body string, headers ...string) *http.Response {
	p.t.Helper()
	request := httptest.NewRequestWithContext(p.t.Context(), method, "http://localhost:8080"+target, strings.NewReader(body))
	for i := 0; i+1 < len(headers); i += 2 {
		request.Header.Set(headers[i], headers[i+1])
	}
	for _, cookie := range p.cookies {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	p.api.handler.ServeHTTP(recorder, request)
	response := recorder.Result()
	response.Request = request
	apitest.CheckResponse(p.t, p.api.spec, response)
	return response
}

func (p *person) set(body string) settings {
	p.t.Helper()
	return want[settings](p.t, p.do(http.MethodPatch, settingsPath, body), http.StatusOK)
}

func (p *person) history(query string) page {
	p.t.Helper()
	return want[page](p.t, p.do(http.MethodGet, path+query, ""), http.StatusOK)
}

var lastKey atomic.Int64

func newKey() string { return "key-" + strconv.FormatInt(lastKey.Add(1), 10) }

// apply returns the id of a new application.
func (p *person) apply() string {
	p.t.Helper()
	return want[item](p.t, p.do(http.MethodPost, "/v1/applications",
		`{"empresa":"Acme","cargo":"Dev","plataforma":"Gupy"}`, "Idempotency-Key", newKey()), http.StatusCreated).ID
}

// reserve must be allowed, and returns the contact's id.
func (p *person) reserve(applicationID string) string {
	p.t.Helper()
	row, allowed, err := p.api.service.Reserve(p.t.Context(), p.id, p.robot, applicationID, newKey())
	if err != nil || !allowed {
		p.t.Fatalf("Reserve = allowed %t, %v", allowed, err)
	}
	return row.ID
}

// wantRefused checks that a new reservation gets this answer.
func (p *person) wantRefused(applicationID string, reason error) {
	p.t.Helper()
	if _, allowed, err := p.api.service.Reserve(p.t.Context(), p.id, p.robot, applicationID, newKey()); allowed || err != reason {
		p.t.Errorf("Reserve = allowed %t, %v; want refused with %v", allowed, err, reason)
	}
}

func (p *person) record(contactID string, result contact.Result) {
	p.t.Helper()
	row, err := p.api.service.Record(p.t.Context(), p.id, p.robot, contactID, result)
	if err != nil || row.Status != string(result) {
		p.t.Fatalf("Record(%s) = %q, %v", result, row.Status, err)
	}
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

// wantProblem also checks that the error names these fields and no others.
func wantProblem(t *testing.T, response *http.Response, status int, fields ...string) {
	t.Helper()
	body := want[struct {
		Fields []struct {
			Name string `json:"campo"`
		} `json:"campos"`
	}](t, response, status)
	var named []string
	for _, field := range body.Fields {
		named = append(named, field.Name)
	}
	if !slices.Equal(named, fields) {
		t.Errorf("the error names %v, want %v", named, fields)
	}
}
