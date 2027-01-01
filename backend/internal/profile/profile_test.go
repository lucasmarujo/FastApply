package profile_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lucasmarujo/FastApply/backend/api/apitest"
	"github.com/lucasmarujo/FastApply/backend/internal/app"
	"github.com/lucasmarujo/FastApply/backend/internal/config"
	"github.com/lucasmarujo/FastApply/backend/internal/database/databasetest"
	"github.com/lucasmarujo/FastApply/backend/internal/keyring"
	"github.com/lucasmarujo/FastApply/backend/internal/servidor"
)

const path = "/v1/profile"

type profile struct {
	Name      string `json:"nome"`
	Role      string `json:"cargo"`
	Resume    string `json:"curriculo"`
	UpdatedAt *int64 `json:"atualizadoEm"`
}

func pair(id string, fill byte) string {
	return id + ":" + base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{fill}, 32))
}

// testAPI is the whole API, with the fake Discord, a real database and the logs it writes.
type testAPI struct {
	handler http.Handler
	pool    *pgxpool.Pool
	spec    *openapi3.T
	logs    *bytes.Buffer
}

func newAPI(t *testing.T) *testAPI {
	t.Helper()
	a := &testAPI{pool: databasetest.New(t), spec: apitest.Load(t), logs: &bytes.Buffer{}}
	a.restart(t, pair("k1", 1))
	return a
}

// restart brings the API back over the same database with other keys.
func (a *testAPI) restart(t *testing.T, rawKeys string) {
	t.Helper()
	keys, err := keyring.Parse(rawKeys)
	if err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{
		PublicURL: &url.URL{Scheme: "http", Host: "localhost:8080"},
		PortalURL: &url.URL{Scheme: "http", Host: "localhost:5173"},
		Discord:   config.Discord{Fake: true},
		DataKeys:  keys,
	}
	log := slog.New(slog.NewJSONHandler(a.logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	a.handler = servidor.Novo(log, app.Routes(cfg, a.pool, log)...).Handler
}

// session makes requests with its own login.
type session struct {
	t       *testing.T
	api     *testAPI
	cookies []*http.Cookie
}

func (a *testAPI) login(t *testing.T, username string) *session {
	t.Helper()
	s := &session{t: t, api: a}
	start := s.do(http.MethodGet, "/v1/auth/discord", "")
	target, err := url.Parse(start.Header.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	s.cookies = start.Cookies()
	query := url.Values{"code": {"falso:" + username}, "state": {target.Query().Get("state")}}
	end := s.do(http.MethodGet, "/v1/auth/discord/callback?"+query.Encode(), "")
	s.cookies = slices.DeleteFunc(end.Cookies(), func(cookie *http.Cookie) bool { return cookie.MaxAge < 0 })
	return s
}

// send does not touch the test, so goroutines may use it.
func (s *session) send(method, target, body string) *http.Response {
	request := httptest.NewRequestWithContext(s.t.Context(), method, "http://localhost:8080"+target, strings.NewReader(body))
	for _, cookie := range s.cookies {
		request.AddCookie(cookie)
	}
	recorder := httptest.NewRecorder()
	s.api.handler.ServeHTTP(recorder, request)
	response := recorder.Result()
	response.Request = request
	return response
}

// do checks every response against the contract.
func (s *session) do(method, target, body string) *http.Response {
	s.t.Helper()
	response := s.send(method, target, body)
	apitest.CheckResponse(s.t, s.api.spec, response)
	return response
}

func (s *session) read() profile {
	s.t.Helper()
	return want[profile](s.t, s.do(http.MethodGet, path, ""), http.StatusOK)
}

func (s *session) put(p profile) *http.Response {
	s.t.Helper()
	return s.do(http.MethodPut, path, encode(s.t, p))
}

func (s *session) save(p profile) profile {
	s.t.Helper()
	return want[profile](s.t, s.put(p), http.StatusOK)
}

func encode(t *testing.T, value any) string {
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
		t.Fatalf("%s %s = %d, want %d: %.300s", response.Request.Method, response.Request.URL.Path, response.StatusCode, status, raw)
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

// same compares what the person wrote, and not when it was saved.
func same(a, b profile) bool {
	return a.Name == b.Name && a.Role == b.Role && a.Resume == b.Resume
}

const resume = "\\documentclass{article}\n% Experiência em Go"

func TestAnotherSessionReadsWhatWasSaved(t *testing.T) {
	api := newAPI(t)
	saved := api.login(t, "maria").save(profile{Name: " Maria Silva ", Role: "Backend", Resume: resume})
	if saved.Name != "Maria Silva" || saved.UpdatedAt == nil {
		t.Fatalf("saved %+v", saved)
	}
	if got := api.login(t, "maria").read(); !same(got, saved) || got.UpdatedAt == nil || *got.UpdatedAt != *saved.UpdatedAt {
		t.Errorf("read %+v, want %+v", got, saved)
	}
}

func TestNeverSavedIsNotSavedEmpty(t *testing.T) {
	maria := newAPI(t).login(t, "maria")
	if got := maria.read(); got != (profile{}) {
		t.Errorf("a new account reads %+v", got)
	}
	maria.save(profile{})
	if got := maria.read(); !same(got, profile{}) || got.UpdatedAt == nil {
		t.Errorf("saved empty reads %+v, want a date", got)
	}
}

func TestEachAccountHasItsOwnProfile(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.login(t, "maria"), api.login(t, "joao")
	mine := maria.save(profile{Name: "Maria", Resume: resume})
	if got := joao.read(); got != (profile{}) {
		t.Errorf("another account reads %+v", got)
	}
	wantProblem(t, joao.put(profile{Name: "João", UpdatedAt: mine.UpdatedAt}), http.StatusConflict)
	joao.save(profile{Name: "João", Resume: "outro"})
	if got := maria.read(); !same(got, mine) {
		t.Errorf("another account changed it to %+v", got)
	}

	nobody := &session{t: t, api: api}
	wantProblem(t, nobody.do(http.MethodGet, path, ""), http.StatusUnauthorized)
	wantProblem(t, nobody.put(profile{Name: "Ninguém"}), http.StatusUnauthorized)
}

func TestTheResumeHoldsUpTo300000Characters(t *testing.T) {
	maria := newAPI(t).login(t, "maria")
	saved := maria.save(profile{Name: "Maria", Resume: strings.Repeat(`ã\"`, 100_000)})
	if got := maria.read(); !same(got, saved) {
		t.Error("the longest résumé came back different")
	}

	over := saved
	over.Resume += "a"
	wantProblem(t, maria.put(over), http.StatusUnprocessableEntity, "curriculo")
	if got := maria.read(); !same(got, saved) || *got.UpdatedAt != *saved.UpdatedAt {
		t.Error("a refused résumé changed what was saved")
	}

	// The worst case on the wire: each character as two \uXXXX.
	escaped := `{"nome":"","cargo":"","curriculo":"` + strings.Repeat(`\ud83d\ude00`, 300_000) + `","atualizadoEm":` + encode(t, saved.UpdatedAt) + `}`
	want[profile](t, maria.do(http.MethodPut, path, escaped), http.StatusOK)
	wantProblem(t, maria.do(http.MethodPut, path, strings.Repeat(" ", 4<<20+1)), http.StatusRequestEntityTooLarge)
	// The other routes keep their own limit.
	wantProblem(t, maria.do(http.MethodPatch, "/v1/recruiter-contacts/settings", strings.Repeat(" ", 128<<10+1)), http.StatusRequestEntityTooLarge)
}

func TestInvalidFieldsAreNamedAndNothingIsSaved(t *testing.T) {
	maria := newAPI(t).login(t, "maria")
	for body, fields := range map[string][]string{
		`{}`: {"nome", "cargo", "curriculo", "atualizadoEm"},
		`{"nome":null,"cargo":1,"curriculo":null,"atualizadoEm":"ontem"}`:                               {"nome", "cargo", "curriculo", "atualizadoEm"},
		`{"nome":"` + strings.Repeat("ã", 201) + `","cargo":"a\nb","curriculo":"","atualizadoEm":null}`: {"nome", "cargo"},
		`{"nome":"","cargo":"","curriculo":"","atualizadoEm":-1}`:                                       {"atualizadoEm"},
		`{"nome":"","cargo":"","curriculo":"","atualizadoEm":9223372036854775807}`:                      {"atualizadoEm"},
	} {
		wantProblem(t, maria.do(http.MethodPut, path, body), http.StatusUnprocessableEntity, fields...)
	}
	wantProblem(t, maria.do(http.MethodPut, path, `{`), http.StatusBadRequest)
	if got := maria.read(); got != (profile{}) {
		t.Errorf("saved %+v", got)
	}
}

func TestAnOldVersionNeverOverwritesANewerOne(t *testing.T) {
	api := newAPI(t)
	laptop, phone := api.login(t, "maria"), api.login(t, "maria")
	first := laptop.save(profile{Name: "Maria", Resume: "um"})
	// The phone still thinks nothing was ever saved.
	wantProblem(t, phone.put(profile{Name: "Celular"}), http.StatusConflict)

	second := phone.save(profile{Name: "Maria", Resume: "dois", UpdatedAt: first.UpdatedAt})
	if *second.UpdatedAt <= *first.UpdatedAt {
		t.Errorf("the version went from %d to %d", *first.UpdatedAt, *second.UpdatedAt)
	}
	wantProblem(t, laptop.put(profile{Name: "Maria", Resume: "três", UpdatedAt: first.UpdatedAt}), http.StatusConflict)
	if got := laptop.read(); !same(got, second) {
		t.Errorf("read %+v, want the newer one", got)
	}
}

func TestOnlyOneOfManySavesAtOnceWins(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	var seen *int64
	for _, round := range []string{"first save", "change"} {
		var (
			group sync.WaitGroup
			codes = make([]int, 8)
			body  = encode(t, profile{Name: "Maria", UpdatedAt: seen})
		)
		for i := range codes {
			group.Go(func() { codes[i] = maria.send(http.MethodPut, path, body).StatusCode })
		}
		group.Wait()
		slices.Sort(codes)
		if codes[0] != http.StatusOK || codes[1] != http.StatusConflict || codes[7] != http.StatusConflict {
			t.Errorf("%s: %v, want one 200 and the rest 409", round, codes)
		}
		seen = maria.read().UpdatedAt
	}
}

func TestTheResumeIsEncryptedAndTheKeyCanBeReplaced(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.login(t, "maria"), api.login(t, "joao")
	saved := maria.save(profile{Name: "Maria", Resume: resume})
	joao.save(profile{Name: "João", Resume: "outro"})

	keyID := func() (id string) {
		t.Helper()
		var readable bool
		if err := api.pool.QueryRow(t.Context(), `SELECT key_id, position('documentclass'::bytea IN sealed_resume) > 0
			FROM base_resume WHERE name = 'Maria'`).Scan(&id, &readable); err != nil {
			t.Fatal(err)
		}
		if readable {
			t.Error("the résumé can be read in the database")
		}
		return id
	}
	if id := keyID(); id != "k1" {
		t.Errorf("sealed with %q", id)
	}

	// Halfway through a rotation, the old text opens and a new save uses the new key.
	api.restart(t, pair("k2", 2)+","+pair("k1", 1))
	if got := maria.read(); !same(got, saved) {
		t.Errorf("with the previous key: %+v", got)
	}
	maria.save(saved)
	if id := keyID(); id != "k2" {
		t.Errorf("saved again with %q", id)
	}

	// Without the previous key, only what was saved again opens.
	api.restart(t, pair("k2", 2))
	if got := maria.read(); !same(got, saved) {
		t.Errorf("after the rotation: %+v", got)
	}
	wantProblem(t, joao.do(http.MethodGet, path, ""), http.StatusInternalServerError)

	// A row copied to another account does not open there.
	if _, err := api.pool.Exec(t.Context(), `UPDATE base_resume SET (sealed_resume, key_id) =
		(SELECT sealed_resume, key_id FROM base_resume WHERE name = 'Maria') WHERE name = 'João'`); err != nil {
		t.Fatal(err)
	}
	wantProblem(t, joao.do(http.MethodGet, path, ""), http.StatusInternalServerError)
}

func TestLogsAndErrorsNeverShowTheProfileOrTheKey(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	private := profile{Name: "Nome-Secreto", Role: "Cargo-Secreto", Resume: "Curriculo-Secreto"}
	saved := maria.save(private)

	var answers strings.Builder
	keep := func(response *http.Response, status int) {
		t.Helper()
		if response.StatusCode != status {
			t.Errorf("answered %d, want %d", response.StatusCode, status)
		}
		raw, _ := io.ReadAll(response.Body)
		answers.Write(raw)
	}
	keep(maria.put(private), http.StatusConflict)
	invalid := saved
	invalid.Name += "\n" + strings.Repeat("a", 201)
	keep(maria.put(invalid), http.StatusUnprocessableEntity)
	api.restart(t, pair("k2", 2))
	keep(maria.do(http.MethodGet, path, ""), http.StatusInternalServerError)
	if _, err := api.pool.Exec(t.Context(), "ALTER TABLE base_resume RENAME TO gone"); err != nil {
		t.Fatal(err)
	}
	keep(maria.put(saved), http.StatusInternalServerError)

	if !strings.Contains(api.logs.String(), "o pedido falhou") {
		t.Fatal("the failures were not logged")
	}
	for _, secret := range []string{"Secreto", pair("", 1)[1:], pair("", 2)[1:]} {
		if strings.Contains(api.logs.String(), secret) || strings.Contains(answers.String(), secret) {
			t.Errorf("a log or an error shows %q", secret)
		}
	}
}
