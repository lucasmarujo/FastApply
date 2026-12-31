package auth_test

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/lucasmarujo/FastApply/backend/internal/auth"
	"github.com/lucasmarujo/FastApply/backend/internal/discord"
	"github.com/lucasmarujo/FastApply/backend/internal/servidor"
)

const (
	exportPath = "/v1/account/export"
	confirm    = `{"confirmacao":"APAGAR"}`
)

// Where each table linked to account shows up in the export. A new table must be added here or to notExported.
var exported = map[string]string{
	"account":           "conta",
	"session":           "sessoes",
	"application":       "candidaturas",
	"application_stage": "candidaturas",
	"interview":         "entrevistas",
	"recruiter_contact": "contatos",
	"robot_device":      "robos",
	"google_connection": "googleAgenda",
	"google_calendar":   "agendasGoogle",
	"google_event":      "eventosGoogle",
}

// The reason each of these stays out of the export.
var notExported = map[string]string{
	"robot_pairing_code": "only the hash of a code that lasts 10 minutes",
}

func TestEveryTableOfTheAccountIsExportedOrLeftOutOnPurpose(t *testing.T) {
	api := newAPI(t)
	rows, err := api.pool.Query(t.Context(), `
		WITH RECURSIVE linked(id) AS (
			SELECT 'account'::regclass::oid
			UNION
			SELECT c.conrelid FROM pg_constraint c JOIN linked l ON c.confrelid = l.id WHERE c.contype = 'f'
		)
		SELECT id::regclass::text FROM linked`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	found := 0
	for rows.Next() {
		var table string
		if err := rows.Scan(&table); err != nil {
			t.Fatal(err)
		}
		found++
		if exported[table] == "" && notExported[table] == "" {
			t.Errorf("the table %s is neither exported nor left out with a reason", table)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if found != len(exported)+len(notExported) {
		t.Errorf("%d tables are linked to account, the lists have %d", found, len(exported)+len(notExported))
	}
}

type owner struct {
	browser *browser
	robot   credential
	revoked credential
}

// fill gives the person at least one row in every table linked to the account.
func (a *testAPI) fill(t *testing.T, person discord.Person) owner {
	t.Helper()
	o := owner{browser: a.browser(t)}
	o.browser.login(person)
	id := read[struct {
		ID string `json:"id"`
	}](t, o.browser.do(http.MethodGet, accountPath), http.StatusOK).ID
	o.robot = read[credential](t, a.pair(t, o.browser.code()), http.StatusCreated)
	o.revoked = read[credential](t, a.pair(t, o.browser.code()), http.StatusCreated)
	o.browser.wantStatus(http.StatusNoContent, http.MethodDelete, robotsPath+"/"+o.revoked.ID)
	o.browser.code()

	insert := func(statement string, args ...any) (created string) {
		t.Helper()
		if err := a.pool.QueryRow(t.Context(), statement, args...).Scan(&created); err != nil {
			t.Fatal(err)
		}
		return created
	}
	application := insert(`INSERT INTO application (account_id, idempotency_key, company, role, platform, notes, search_text, sent_at, updated_at)
		VALUES ($1, 'k', $2, 'Backend', 'Gupy', 'notas', 'x', now(), now()) RETURNING id`, id, "Empresa de "+person.DisplayName)
	a.exec(t, `INSERT INTO application_stage VALUES ($1, 0, 'enviada', now()), ($1, 1, 'triagem', now())`, application)
	interview := insert(`INSERT INTO interview (account_id, application_id, idempotency_key, request_hash, title, starts_at, minutes, time_zone, updated_at)
		VALUES ($1, $2, 'k', sha256($3), 'Conversa com RH', now(), 30, 'America/Sao_Paulo', now()) RETURNING id`, id, application, []byte("pedido"+person.ID))
	a.exec(t, `INSERT INTO recruiter_contact (account_id, application_id, robot_device_id, idempotency_key, status, reserved_at, updated_at)
		VALUES ($1, $2, $3, 'k', 'enviado', now(), now())`, id, application, o.robot.ID)
	a.exec(t, `INSERT INTO google_connection (account_id, connected, credential, may_create_calendar, lease_token, lease_until, synced_at)
		VALUES ($1, true, sha256($2), false, gen_random_uuid(), now(), now())`, id, []byte("google"+person.ID))
	calendar := insert(`INSERT INTO google_calendar (account_id, google_id) VALUES ($1, 'agenda') RETURNING id`, id)
	a.exec(t, `UPDATE google_connection SET calendar_id = $2 WHERE account_id = $1`, id, calendar)
	a.exec(t, `INSERT INTO google_event (interview_id, calendar_id, account_id, present, sent_version, sent_reminder)
		VALUES ($1, $2, $3, true, now(), 30)`, interview, calendar, id)
	return o
}

func (o owner) export(t *testing.T) (string, map[string]any) {
	t.Helper()
	response := o.browser.wantStatus(http.StatusOK, http.MethodGet, exportPath)
	if got := response.Header.Get("Content-Disposition"); !strings.HasPrefix(got, "attachment") {
		t.Errorf("Content-Disposition = %q", got)
	}
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	var file map[string]any
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	return string(raw), file
}

// secrets are the values in the database that must never leave it, in the ways JSON could carry them.
func (a *testAPI) secrets(t *testing.T) []string {
	t.Helper()
	var stored []string
	if err := a.pool.QueryRow(t.Context(), `SELECT array_agg(s) FROM (
		SELECT encode(token_hash, 'hex') FROM session
		UNION ALL SELECT encode(credential_hash, 'hex') FROM robot_device
		UNION ALL SELECT encode(code_hash, 'hex') FROM robot_pairing_code
		UNION ALL SELECT encode(request_hash, 'hex') FROM interview
		UNION ALL SELECT encode(credential, 'hex') FROM google_connection
		UNION ALL SELECT replace(lease_token::text, '-', '') FROM google_connection
	) AS t(s)`).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	var all []string
	for _, encoded := range stored {
		raw, err := hex.DecodeString(encoded)
		if err != nil {
			t.Fatal(err)
		}
		all = append(all, encoded, base64.StdEncoding.EncodeToString(raw))
		if len(raw) == 16 { // a uuid as PostgreSQL writes it
			all = append(all, encoded[:8]+"-"+encoded[8:12]+"-"+encoded[12:16]+"-"+encoded[16:20]+"-"+encoded[20:])
		}
	}
	return all
}

func TestExportBringsEverythingButSecrets(t *testing.T) {
	api := newAPI(t)
	person := api.fill(t, maria)
	api.fill(t, joao)

	raw, file := person.export(t)
	for table, key := range exported {
		if list, isList := file[key].([]any); file[key] == nil || isList && len(list) == 0 {
			t.Errorf("%s is missing: %q is empty", table, key)
		}
	}
	for _, want := range []string{maria.ID, "Empresa de Maria Silva", "triagem", "America/Sao_Paulo", person.robot.ID, person.revoked.ID} {
		if !strings.Contains(raw, want) {
			t.Errorf("the export lacks %q", want)
		}
	}
	if strings.Contains(raw, "João") {
		t.Error("the export has another account's data")
	}
	secrets := append(api.secrets(t), person.robot.Secret, person.revoked.Secret, person.browser.cookie("fa_sessao"))
	for _, secret := range secrets {
		if strings.Contains(raw, secret) {
			t.Errorf("the export has a secret of %d characters", len(secret))
		}
	}
	wantProblem(t, api.browser(t).do(http.MethodGet, exportPath), http.StatusUnauthorized, "sem_sessao")
}

// rows counts, per table linked to the account, what the database holds.
func (a *testAPI) rows(t *testing.T) map[string]int {
	t.Helper()
	counts := map[string]int{}
	for table := range exported {
		counts[table] = a.count(t, table)
	}
	for table := range notExported {
		counts[table] = a.count(t, table)
	}
	return counts
}

func TestDeletingAnAccountErasesItAndOnlyIt(t *testing.T) {
	api := newAPI(t)
	other := api.fill(t, joao)
	alone := api.rows(t)
	otherBefore, _ := other.export(t)
	person := api.fill(t, maria)
	second := api.browser(t)
	second.login(maria)
	cookie := person.browser.cookie("fa_sessao")
	api.exec(t, "DELETE FROM audit_log")

	visitor := api.browser(t)
	wantProblem(t, visitor.send(http.MethodDelete, accountPath, confirm), http.StatusUnauthorized, "sem_sessao")
	wantProblem(t, person.browser.send(http.MethodDelete, accountPath, confirm, "Sec-Fetch-Site", "cross-site"), http.StatusForbidden, "origem_recusada")
	for _, body := range []string{``, `{}`, `null`, `{"confirmacao":"apagar"}`, `{"confirmacao":true}`} {
		wantProblem(t, person.browser.send(http.MethodDelete, accountPath, body), http.StatusUnprocessableEntity, "validacao_falhou")
	}
	wantProblem(t, person.browser.send(http.MethodDelete, accountPath, `x`), http.StatusBadRequest, "dados_invalidos")
	if got := api.count(t, "account"); got != 2 {
		t.Fatalf("a refused request left %d accounts", got)
	}

	if got := person.browser.send(http.MethodDelete, accountPath, confirm).StatusCode; got != http.StatusNoContent {
		t.Fatalf("deleting answered %d", got)
	}
	if person.browser.cookie("fa_sessao") != "" {
		t.Error("the cookie stayed in the browser")
	}
	for table, got := range api.rows(t) {
		if got != alone[table] {
			t.Errorf("%s has %d rows, want the %d of the other account", table, got, alone[table])
		}
	}
	wantProblem(t, visitor.do(http.MethodGet, accountPath, "Cookie", "fa_sessao="+cookie), http.StatusUnauthorized, "sem_sessao")
	wantProblem(t, second.do(http.MethodGet, accountPath), http.StatusUnauthorized, "sem_sessao")
	wantProblem(t, api.pulse(t, person.robot.Secret, `{"versao":"1","gmail_conectado":true}`), http.StatusUnauthorized, "robo_nao_pareado")
	if after, _ := other.export(t); after != otherBefore {
		t.Error("the other account changed")
	}

	var left string
	if err := api.pool.QueryRow(t.Context(), "SELECT json_agg(a)::text FROM audit_log a").Scan(&left); err != nil {
		t.Fatal(err)
	}
	today := time.Now().UTC().Format(time.DateOnly)
	if want := `[{"event":"conta_apagada","result":"concluido","day":"` + today + `"}]`; left != want {
		t.Errorf("the audit kept %s, want %s", left, want)
	}
}

func (a *testAPI) audited(t *testing.T, event string) int {
	t.Helper()
	var total int
	if err := a.pool.QueryRow(t.Context(), "SELECT count(*) FROM audit_log WHERE event = $1", event).Scan(&total); err != nil {
		t.Fatal(err)
	}
	return total
}

func TestAuditRecordsRobotsAndTheStartOfEachBlock(t *testing.T) {
	api := newAPI(t)
	person := api.browser(t)
	person.login(maria)
	paired := read[credential](t, api.pair(t, person.code()), http.StatusCreated)
	person.wantStatus(http.StatusNoContent, http.MethodDelete, robotsPath+"/"+paired.ID)
	person.wantStatus(http.StatusNotFound, http.MethodDelete, robotsPath+"/"+paired.ID)

	for range 9 {
		api.pair(t, "AAAAAAAA", "X-Forwarded-For", attackerIP)
	}
	if got := api.audited(t, "bloqueio_por_tentativas"); got != 0 {
		t.Fatalf("%d blocks recorded before the tenth failure", got)
	}
	for range 3 {
		api.pair(t, "AAAAAAAA", "X-Forwarded-For", attackerIP)
	}
	attacker := api.browser(t)
	for range 11 {
		started := attacker.do(http.MethodGet, loginPath, "X-Forwarded-For", otherIP)
		if started.StatusCode != http.StatusFound {
			break // blocked
		}
		state := parse(t, started.Header.Get("Location")).Query().Get("state")
		attacker.do(http.MethodGet, callbackPath+"?code=wrong&state="+state, "X-Forwarded-For", otherIP)
	}
	for event, want := range map[string]int{"robo_pareado": 1, "robo_desconectado": 1, "bloqueio_por_tentativas": 2, "conta_apagada": 0} {
		if got := api.audited(t, event); got != want {
			t.Errorf("%s recorded %d times, want %d", event, got, want)
		}
	}

	api.exec(t, "DROP TABLE audit_log")
	for range 10 {
		wantProblem(t, api.pair(t, "AAAAAAAA", "X-Forwarded-For", "203.0.113.200"), http.StatusUnprocessableEntity, "codigo_recusado")
	}
	if !strings.Contains(api.logs.String(), "o bloqueio não entrou na auditoria") {
		t.Error("the failure to record a block was not logged")
	}
}

func TestAuditRecordsLastNinetyDays(t *testing.T) {
	api := newAPI(t)
	api.exec(t, `INSERT INTO audit_log (event, result, day)
		SELECT 'conta_apagada', 'concluido', (now() AT TIME ZONE 'UTC')::date - age FROM unnest(ARRAY[0, 89, 90, 400]) AS age`)
	ctx, stop := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() {
		defer close(done)
		auth.CleanAuditLog(ctx, api.pool, slog.New(slog.DiscardHandler))
	}()
	for deadline := time.Now().Add(5 * time.Second); api.count(t, "audit_log") != 2; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("%d records left, want 2", api.count(t, "audit_log"))
		}
	}
	stop()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("the cleanup did not stop")
	}
}

// largeExport starts an export far bigger than what the sockets hold, on a server with a short write timeout.
func largeExport(t *testing.T) (*testAPI, *http.Response) {
	t.Helper()
	api := newAPI(t)
	log := slog.New(slog.NewJSONHandler(api.logs, nil))
	cfg := auth.Config{PublicURL: parse(t, "http://localhost:8080"), PortalURL: parse(t, portal)}
	server := httptest.NewUnstartedServer(servidor.Novo(log, auth.New(cfg, api.provider, api.pool, log).Routes()...).Handler)
	server.Config.WriteTimeout = time.Second
	person := api.browser(t)
	person.login(maria)
	api.exec(t, `WITH created AS (
		INSERT INTO application (account_id, idempotency_key, company, role, platform, notes, search_text, sent_at, updated_at)
		SELECT id, n::text, 'Empresa Exemplo', 'Backend', 'Gupy', repeat('x', 3000), 'x', now(), now()
		FROM account, generate_series(1, 10000) AS n RETURNING id
	) INSERT INTO application_stage SELECT id, 0, 'enviada', now() FROM created`)
	server.Start()
	t.Cleanup(server.Close)

	request, err := http.NewRequestWithContext(t.Context(), http.MethodGet, server.URL+exportPath, nil)
	if err != nil {
		t.Fatal(err)
	}
	request.AddCookie(&http.Cookie{Name: "fa_sessao", Value: person.cookie("fa_sessao")})
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = response.Body.Close() })
	if response.StatusCode != http.StatusOK {
		t.Fatalf("the export answered %d", response.StatusCode)
	}
	return api, response
}

// exportBackend proves the streaming: the answer has started and nobody reads it yet, so rows collected in memory
// would mean a finished query, while streamed ones leave it running.
func exportBackend(t *testing.T, api *testAPI) (pid int) {
	t.Helper()
	if err := api.pool.QueryRow(t.Context(), `SELECT pid FROM pg_stat_activity
		WHERE datname = current_database() AND state = 'active' AND query LIKE '-- name: ExportApplications %'`).Scan(&pid); err != nil {
		t.Fatalf("the export is not streaming: %v", err)
	}
	return pid
}

func TestLargeExportStreamsPastTheWriteTimeout(t *testing.T) {
	api, response := largeExport(t)
	exportBackend(t, api)
	time.Sleep(1500 * time.Millisecond) // longer than the server's write timeout
	file := decode[struct {
		Applications []struct{} `json:"candidaturas"`
		Events       []struct{} `json:"eventosGoogle"`
	}](t, response)
	if len(file.Applications) != 10000 || file.Events == nil {
		t.Errorf("got %d applications", len(file.Applications))
	}
}

func TestExportCutByTheDatabaseDoesNotLookComplete(t *testing.T) {
	api, response := largeExport(t)
	api.exec(t, "SELECT pg_terminate_backend($1)", exportBackend(t, api))
	if raw, err := io.ReadAll(response.Body); err == nil {
		t.Errorf("a truncated export of %d bytes ended as complete", len(raw))
	}
	if !strings.Contains(api.logs.String(), "a exportação foi interrompida") {
		t.Error("the failure was not logged")
	}
}

func TestExportsLeaveRoomForEveryone(t *testing.T) {
	api, first := largeExport(t)
	export := func(session string) *http.Response {
		request, err := http.NewRequestWithContext(t.Context(), http.MethodGet, first.Request.URL.String(), nil)
		if err != nil {
			t.Fatal(err)
		}
		request.AddCookie(&http.Cookie{Name: "fa_sessao", Value: session})
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = response.Body.Close() })
		return response
	}
	refused := func(why string, response *http.Response) {
		t.Helper()
		wantProblem(t, response, http.StatusTooManyRequests, "muitos_pedidos")
		if response.Header.Get("Retry-After") == "" {
			t.Errorf("%s: the refusal does not say how long to wait", why)
		}
	}
	session := func(who discord.Person) string {
		person := api.browser(t)
		person.login(who)
		return person.cookie("fa_sessao")
	}
	mine, second, third := session(maria), session(joao), session(discord.Person{ID: "103", Username: "ana", DisplayName: "Ana Lima"})
	api.exec(t, `INSERT INTO application (account_id, idempotency_key, company, role, platform, notes, search_text, sent_at, updated_at)
		SELECT id, n::text, 'Empresa Exemplo', 'Backend', 'Gupy', repeat('x', 3000), 'x', now(), now()
		FROM account, generate_series(1, 10000) AS n WHERE username = 'joao'`)

	refused("the same account", export(mine))
	other := export(second)
	if other.StatusCode != http.StatusOK {
		t.Fatalf("one account kept the other from exporting: %d", other.StatusCode)
	}
	refused("a third account", export(third))

	_ = first.Body.Close()
	for deadline := time.Now().Add(5 * time.Second); export(mine).StatusCode != http.StatusOK; time.Sleep(50 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("a cancelled export still holds its place")
		}
	}
	logs := api.logs.String()
	if !strings.Contains(logs, "a exportação foi interrompida") || strings.Contains(logs, "->127.0.0.1") {
		t.Errorf("the cancelled export must be logged without the person's address: %s", logs)
	}
}
