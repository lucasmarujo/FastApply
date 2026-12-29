package auth_test

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/lucasmarujo/FastApply/backend/api/apitest"
	"github.com/lucasmarujo/FastApply/backend/internal/auth"
)

const (
	robotsPath  = "/v1/robot-devices"
	codesPath   = robotsPath + "/pairing-codes"
	pairingPath = "/v1/robo/pareamento"
	pulsePath   = "/v1/robo/pulso"
)

type robot struct {
	ID       string     `json:"id"`
	Name     string     `json:"nome"`
	Version  string     `json:"versao"`
	Gmail    bool       `json:"gmail_conectado"`
	Online   bool       `json:"online"`
	PairedAt time.Time  `json:"pareado_em"`
	SeenAt   *time.Time `json:"visto_em"`
}

type credential struct {
	ID     string `json:"id"`
	Secret string `json:"credencial"`
}

func (b *browser) send(method, path, body string, headers ...string) *http.Response {
	b.t.Helper()
	request, err := http.NewRequestWithContext(b.t.Context(), method, b.api.url+path, strings.NewReader(body))
	if err != nil {
		b.t.Fatal(err)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		request.Header.Set(headers[i], headers[i+1])
	}
	response, err := b.client.Do(request)
	if err != nil {
		b.t.Fatal(err)
	}
	b.t.Cleanup(func() { _ = response.Body.Close() })
	apitest.CheckResponse(b.t, b.api.spec, response)
	return response
}

func read[T any](t *testing.T, response *http.Response, status int) (value T) {
	t.Helper()
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != status {
		t.Fatalf("%s answered %d, want %d: %s", response.Request.URL.Path, response.StatusCode, status, raw)
	}
	if err := json.Unmarshal(raw, &value); err != nil {
		t.Fatal(err)
	}
	return value
}

func (b *browser) code() string {
	b.t.Helper()
	got := read[struct {
		Code      string    `json:"codigo"`
		ExpiresAt time.Time `json:"expira_em"`
	}](b.t, b.do(http.MethodPost, codesPath), http.StatusCreated)
	if left := time.Until(got.ExpiresAt); left < 9*time.Minute || left > 11*time.Minute {
		b.t.Errorf("the code expires in %s", left)
	}
	return got.Code
}

// pair answers from a computer that has no session.
func (a *testAPI) pair(t *testing.T, code string, headers ...string) *http.Response {
	t.Helper()
	return a.browser(t).send(http.MethodPost, pairingPath, `{"codigo":"`+code+`","nome":"Notebook de casa"}`, headers...)
}

func (a *testAPI) pulse(t *testing.T, secret, body string) *http.Response {
	t.Helper()
	return a.browser(t).send(http.MethodPost, pulsePath, body, "Authorization", "Bearer "+secret)
}

func (b *browser) robots() []robot {
	b.t.Helper()
	return read[[]robot](b.t, b.do(http.MethodGet, robotsPath), http.StatusOK)
}

func TestRobotPairsShowsUpAndIsRevoked(t *testing.T) {
	api := newAPI(t)
	person, stranger := api.browser(t), api.browser(t)
	person.login(maria)
	stranger.login(joao)

	code := person.code()
	paired := read[credential](t, api.pair(t, " "+strings.ToLower(code[:4])+"-"+code[4:]+" "), http.StatusCreated)
	list := person.robots()
	if len(list) != 1 || list[0].ID != paired.ID || list[0].Name != "Notebook de casa" || list[0].Online || list[0].SeenAt != nil {
		t.Fatalf("after pairing: %+v", list)
	}
	if got := stranger.robots(); len(got) != 0 {
		t.Errorf("another account sees %+v", got)
	}

	if got := api.pulse(t, paired.Secret, `{"versao":"0.1.0","gmail_conectado":true}`).StatusCode; got != http.StatusNoContent {
		t.Fatalf("the pulse answered %d", got)
	}
	if got := person.robots()[0]; !got.Online || !got.Gmail || got.Version != "0.1.0" || got.SeenAt == nil {
		t.Errorf("after the pulse: %+v", got)
	}
	if _, err := api.pool.Exec(t.Context(), "UPDATE robot_device SET last_seen_at = now() - interval '91 seconds'"); err != nil {
		t.Fatal(err)
	}
	if got := person.robots()[0]; got.Online {
		t.Error("a robot silent for 91 seconds is online")
	}

	for _, id := range []string{paired.ID, "x"} {
		wantProblem(t, stranger.do(http.MethodDelete, robotsPath+"/"+id), http.StatusNotFound, "nao_encontrado")
	}
	person.wantStatus(http.StatusNoContent, http.MethodDelete, robotsPath+"/"+paired.ID)
	wantProblem(t, person.do(http.MethodDelete, robotsPath+"/"+paired.ID), http.StatusNotFound, "nao_encontrado")
	wantProblem(t, api.pulse(t, paired.Secret, `{"versao":"0.1.0","gmail_conectado":true}`), http.StatusUnauthorized, "robo_nao_pareado")
	if got := person.robots(); len(got) != 0 {
		t.Errorf("after revoking: %+v", got)
	}
}

func TestCodeWorksOnceAndOnlyWhileItLasts(t *testing.T) {
	api := newAPI(t)
	person := api.browser(t)
	person.login(maria)

	replaced := person.code()
	code := person.code()
	wantProblem(t, api.pair(t, replaced), http.StatusUnprocessableEntity, "codigo_recusado")

	statuses := make([]int, 5)
	var group sync.WaitGroup
	for n := range statuses {
		group.Go(func() { statuses[n] = api.pair(t, code).StatusCode })
	}
	group.Wait()
	created := 0
	for _, status := range statuses {
		if status == http.StatusCreated {
			created++
		}
	}
	if created != 1 || len(person.robots()) != 1 {
		t.Errorf("one code paired %d robots: %v", created, statuses)
	}

	expired := person.code()
	if _, err := api.pool.Exec(t.Context(), "UPDATE robot_pairing_code SET expires_at = now()"); err != nil {
		t.Fatal(err)
	}
	wantProblem(t, api.pair(t, expired), http.StatusUnprocessableEntity, "codigo_recusado")
}

func TestGuessingCodesBlocksTheAddressButNotTheLogin(t *testing.T) {
	api := newAPI(t)
	person := api.browser(t)
	person.login(maria)
	for n := range 10 {
		// A right code in the middle does not start the count over.
		if n == 5 {
			read[credential](t, api.pair(t, person.code(), "X-Forwarded-For", attackerIP), http.StatusCreated)
		}
		wantProblem(t, api.pair(t, "AAAAAAAA", "X-Forwarded-For", attackerIP), http.StatusUnprocessableEntity, "codigo_recusado")
	}
	code := person.code()
	wantProblem(t, api.pair(t, code, "X-Forwarded-For", attackerIP), http.StatusTooManyRequests, "muitas_tentativas")
	if got := api.browser(t).do(http.MethodGet, loginPath, "X-Forwarded-For", attackerIP).StatusCode; got != http.StatusFound {
		t.Errorf("the login answered %d", got)
	}
	read[credential](t, api.pair(t, code, "X-Forwarded-For", otherIP), http.StatusCreated)
}

func TestAccountKeepsAtMostTenRobots(t *testing.T) {
	api := newAPI(t)
	person := api.browser(t)
	person.login(maria)
	var last credential
	for range 10 {
		last = read[credential](t, api.pair(t, person.code()), http.StatusCreated)
	}
	wantProblem(t, person.do(http.MethodPost, codesPath), http.StatusConflict, "conflito")
	person.wantStatus(http.StatusNoContent, http.MethodDelete, robotsPath+"/"+last.ID)
	person.code()
}

func TestRobotRoutesRefuseWrongRequests(t *testing.T) {
	api := newAPI(t)
	visitor, person := api.browser(t), api.browser(t)
	person.login(maria)
	paired := read[credential](t, api.pair(t, person.code()), http.StatusCreated)

	wantProblem(t, visitor.do(http.MethodPost, codesPath), http.StatusUnauthorized, "sem_sessao")
	wantProblem(t, visitor.do(http.MethodGet, robotsPath), http.StatusUnauthorized, "sem_sessao")
	wantProblem(t, visitor.do(http.MethodDelete, robotsPath+"/"+paired.ID), http.StatusUnauthorized, "sem_sessao")
	wantProblem(t, visitor.do(http.MethodGet, robotsPath, "Authorization", "Bearer "+paired.Secret), http.StatusUnauthorized, "sem_sessao")
	wantProblem(t, person.do(http.MethodPost, codesPath, "Sec-Fetch-Site", "cross-site"), http.StatusForbidden, "origem_recusada")
	wantProblem(t, api.pair(t, "AAAAAAAA", "Sec-Fetch-Site", "cross-site"), http.StatusForbidden, "origem_recusada")

	for _, body := range []string{`{}`, `{"codigo":"ABC","nome":""}`, `{"codigo":"AAAAAAA1","nome":"` + strings.Repeat("a", 61) + `"}`, `{"codigo":1,"nome":"a\nb"}`} {
		wantProblem(t, visitor.send(http.MethodPost, pairingPath, body), http.StatusUnprocessableEntity, "validacao_falhou")
	}
	wantProblem(t, visitor.send(http.MethodPost, pairingPath, `x`), http.StatusBadRequest, "dados_invalidos")
	for _, body := range []string{`{}`, `{"versao":"1"}`, `{"versao":"` + strings.Repeat("1", 41) + `","gmail_conectado":true}`} {
		wantProblem(t, api.pulse(t, paired.Secret, body), http.StatusUnprocessableEntity, "validacao_falhou")
	}
	for _, header := range []string{"", paired.Secret, "Bearer ", "Bearer x", "Bearer fa_robo_x"} {
		refused := visitor.send(http.MethodPost, pulsePath, `{}`, "Authorization", header)
		wantProblem(t, refused, http.StatusUnauthorized, "robo_nao_pareado")
		if refused.Header.Get("WWW-Authenticate") != "Bearer" {
			t.Errorf("%q came without WWW-Authenticate", header)
		}
	}
}

func TestEachRobotHasItsOwnLimit(t *testing.T) {
	api := newAPI(t, auth.Limits{Reads: 20, Writes: 3})
	person := api.browser(t)
	person.login(maria)
	first := read[credential](t, api.pair(t, person.code()), http.StatusCreated)
	second := read[credential](t, api.pair(t, person.code()), http.StatusCreated)
	const pulse = `{"versao":"","gmail_conectado":false}`
	for range 3 {
		if got := api.pulse(t, first.Secret, pulse).StatusCode; got != http.StatusNoContent {
			t.Fatalf("the pulse answered %d", got)
		}
	}
	wantProblem(t, api.pulse(t, first.Secret, pulse), http.StatusTooManyRequests, "muitos_pedidos")
	if got := api.pulse(t, second.Secret, pulse).StatusCode; got != http.StatusNoContent {
		t.Errorf("the other robot answered %d", got)
	}
}

func TestCodeAndCredentialAreNeverStoredNorLogged(t *testing.T) {
	api := newAPI(t)
	person := api.browser(t)
	person.login(maria)
	waiting := person.code()
	var stored string
	if err := api.pool.QueryRow(t.Context(), "SELECT row_to_json(c)::text FROM robot_pairing_code c").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	paired := read[credential](t, api.pair(t, waiting), http.StatusCreated)
	var device string
	if err := api.pool.QueryRow(t.Context(), "SELECT row_to_json(d)::text FROM robot_device d").Scan(&device); err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{waiting, paired.Secret} {
		if strings.Contains(stored+device+api.logs.String(), secret) {
			t.Errorf("a secret of %d characters was kept", len(secret))
		}
	}
}
