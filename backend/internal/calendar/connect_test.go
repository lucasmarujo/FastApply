package calendar_test

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/lucasmarujo/FastApply/backend/internal/google"
)

func TestConnectAsksOnlyForTheAppCalendar(t *testing.T) {
	maria := newAPI(t).login(t, "maria")
	response := maria.do(http.MethodGet, path+"/connect", "")
	target, err := url.Parse(response.Header.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	query := target.Query()
	if target.Path != "/v1/dev/google" || query.Get("scope") != google.Scope || query.Get("access_type") != "offline" ||
		query.Get("prompt") != "consent select_account" || query.Get("state") == "" {
		t.Errorf("connect goes to %s", target)
	}
	cookies := response.Cookies()
	if len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].MaxAge != 600 || !strings.HasPrefix(cookies[0].Name, "fa_google_") {
		t.Errorf("the attempt cookie is %+v", cookies)
	}
}

func TestConnectingPublishesTheInterviewsThatHaveNotEnded(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	acme := maria.apply("Tacto", "Dev <Sênior> & Cia")
	api.exec(t, "UPDATE application SET notes = 'pedir 14 mil' WHERE id = $1", acme)
	sp, _ := time.LoadLocation(saoPaulo)
	day := time.Now().In(sp).AddDate(0, 0, 30)
	lateNight := time.Date(day.Year(), day.Month(), day.Day(), 23, 30, 0, 0, sp)
	lisbon, _ := time.LoadLocation("Europe/Lisbon")
	later := time.Now().In(lisbon).AddDate(0, 0, 40)
	morning := time.Date(later.Year(), later.Month(), later.Day(), 10, 0, 0, 0, lisbon)

	maria.schedule(acme, "Entrevista técnica", lateNight, 60, saoPaulo)
	maria.schedule(acme, "Conversa em andamento", minute(-10*time.Minute), 60, saoPaulo)
	maria.schedule(acme, "Conversa que acabou", minute(-62*time.Minute), 60, saoPaulo)
	maria.schedule(acme, "Conversa em Lisboa", morning, 45, "Europe/Lisbon")
	maria.cancel(maria.schedule(acme, "Conversa cancelada", lateNight.Add(time.Hour), 30, saoPaulo), true)

	maria.connect("ana")
	if state := maria.connection(); state.State != "conectada" || state.Pending != 3 {
		t.Errorf("before the sync the connection is %+v", state)
	}
	api.sync(t)

	if calendars := api.google.Calendars("ana"); !slices.Equal(calendars, []string{"FastApply"}) {
		t.Errorf("the account has calendars %v", calendars)
	}
	events := api.google.Events("ana")
	var summaries []string
	for _, event := range events {
		summaries = append(summaries, event.Summary)
	}
	wantSummaries := []string{"Conversa em andamento · Tacto", "Entrevista técnica · Tacto", "Conversa em Lisboa · Tacto"}
	if !slices.Equal(summaries, wantSummaries) {
		t.Fatalf("published %v, want %v", summaries, wantSummaries)
	}

	night := events[1]
	date := lateNight.Format("2006-01-02")
	next := lateNight.AddDate(0, 0, 1).Format("2006-01-02")
	if night.Start != date+"T23:30:00-03:00" || night.End != next+"T00:30:00-03:00" || night.TimeZone != saoPaulo {
		t.Errorf("the late interview runs %s to %s in %s", night.Start, night.End, night.TimeZone)
	}
	if night.Visibility != "private" || night.Attendees != 0 || night.UseDefault || !slices.Equal(night.Reminders, []int{30}) {
		t.Errorf("the late interview is %+v", night)
	}
	if night.Description != "Cargo: Dev &lt;Sênior&gt; &amp; Cia\n\nCriado pelo FastApply" {
		t.Errorf("the description is %q", night.Description)
	}
	if ongoing := events[0]; len(ongoing.Reminders) != 0 || ongoing.UseDefault {
		t.Errorf("the interview that started has reminders %v", ongoing.Reminders)
	}
	if events[2].TimeZone != "Europe/Lisbon" || !strings.HasSuffix(events[2].Start, "T10:00:00Z") && !strings.Contains(events[2].Start, "T10:00:00+") {
		t.Errorf("the Lisbon interview starts %s in %s", events[2].Start, events[2].TimeZone)
	}
	for _, event := range events {
		for _, hidden := range []string{"pedir 14 mil", "Lever", "enviada", "triagem"} {
			if strings.Contains(event.Summary+event.Description, hidden) {
				t.Errorf("%q reached Google in %+v", hidden, event)
			}
		}
	}

	state := maria.connection()
	if state.State != "conectada" || state.Pending != 0 || state.SyncedAt == nil || state.Failing {
		t.Errorf("after the sync the connection is %+v", state)
	}
}

func TestSyncingAgainWithoutChangesCallsNothing(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista técnica", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)
	calls := api.google.Calls()

	api.sync(t)
	maria.connect("ana")
	api.sync(t)
	if events := api.google.Events("ana"); len(events) != 1 {
		t.Errorf("Google has %d events", len(events))
	}
	// Connecting again only reads the calendar it already has, and the event is already right.
	if extra := api.google.Calls() - calls; extra != 1 {
		t.Errorf("the second round made %d calls, want only the calendar check", extra)
	}
}

func TestLogsHoldNothingPersonal(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	acme := maria.apply("Empresa-secreta", "Cargo-secreto")
	maria.schedule(acme, "Titulo-secreto", minute(48*time.Hour), 60, saoPaulo)
	maria.schedule(acme, "Titulo-secreto-2", minute(72*time.Hour), 60, saoPaulo)
	api.google.FailNext("create the event", http.StatusBadRequest, "invalid", 1)
	api.google.FailNext("create the event", http.StatusServiceUnavailable, "backendError", 1)
	maria.connect("ana")
	maria.comeBack(url.Values{"state": {maria.startConnecting()}, "code": {"falso-codigo:ana:sem-agenda"}})
	api.sync(t)

	logs := api.logs.String()
	if !strings.Contains(logs, "o Google recusou um evento") || !strings.Contains(logs, "a sincronização com o Google falhou") {
		t.Fatalf("the failures were not logged: %s", logs)
	}
	for _, secret := range []string{"Empresa-secreta", "Cargo-secreto", "Titulo-secreto", "falso-refresh", "falso-codigo", "falso-acesso", "falso-segredo", "@group.calendar", "state="} {
		if strings.Contains(logs, secret) {
			t.Errorf("the logs hold %q", secret)
		}
	}
}

func TestAReturnFromAnotherBrowserOrAccountChangesNothing(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.login(t, "maria"), api.login(t, "joao")
	maria.connect("ana")
	api.sync(t)
	invalid := portal + "/?erro_google=pedido_invalido#integracoes"

	// Joao's browser never started this attempt.
	state := maria.startConnecting()
	if landed := joao.comeBack(url.Values{"state": {state}, "code": {"falso-codigo:bia"}}); landed != invalid {
		t.Errorf("another browser landed on %q", landed)
	}
	// A state nobody started.
	if landed := maria.comeBack(url.Values{"state": {state + "x"}, "code": {"falso-codigo:bia"}}); landed != invalid {
		t.Errorf("a forged state landed on %q", landed)
	}
	// A return already used: the browser dropped its cookie.
	state = maria.startConnecting()
	maria.comeBack(url.Values{"state": {state}, "error": {"access_denied"}})
	if landed := maria.comeBack(url.Values{"state": {state}, "code": {"falso-codigo:bia"}}); landed != invalid {
		t.Errorf("a used attempt landed on %q", landed)
	}

	if len(api.google.Calendars("bia")) != 0 || joao.connection().State != "desconectada" {
		t.Error("an invalid return connected someone")
	}
	if state := maria.connection(); state.State != "conectada" {
		t.Errorf("Maria's connection became %+v", state)
	}
}

func TestAnAttemptBelongsToTheAccountThatStartedIt(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	state := maria.startConnecting()
	// Joao logs in on Maria's browser before Google sends it back.
	joao := api.login(t, "joao")
	joaoSession := joao.jar.Cookies(&url.URL{Scheme: "http", Host: "localhost:8080", Path: "/"})
	maria.jar.SetCookies(&url.URL{Scheme: "http", Host: "localhost:8080", Path: "/"}, joaoSession)

	if landed := maria.comeBack(url.Values{"state": {state}, "code": {"falso-codigo:ana"}}); landed != portal+"/?erro_google=pedido_invalido#integracoes" {
		t.Errorf("the return in another account landed on %q", landed)
	}
	if joao.connection().State != "desconectada" {
		t.Error("Joao got Maria's attempt")
	}
}

func TestEachAccountSeesOnlyItsConnection(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.login(t, "maria"), api.login(t, "joao")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista técnica", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	if state := joao.connection(); state.State != "desconectada" || state.Pending != 0 || state.SyncedAt != nil {
		t.Errorf("Joao sees %+v", state)
	}
	if state := maria.connection(); state.State != "conectada" || state.SyncedAt == nil {
		t.Errorf("Maria sees %+v", state)
	}
}

func TestTheCredentialOnlyOpensForItsAccountAndKey(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.login(t, "maria"), api.login(t, "joao")
	maria.connect("ana")
	api.sync(t)

	var sealed []byte
	if err := api.pool.QueryRow(t.Context(), "SELECT credential FROM google_connection WHERE account_id = $1", maria.id).Scan(&sealed); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(sealed), "falso-refresh") {
		t.Error("the credential is stored in clear")
	}
	if body := maria.do(http.MethodGet, path, ""); strings.Contains(readAll(t, body), "falso-") {
		t.Error("the connection shows the credential")
	}

	// Maria's credential copied to Joao's row does not open.
	joao.schedule(joao.apply("Globex", "Dev"), "Conversa", minute(48*time.Hour), 60, saoPaulo)
	api.exec(t, `INSERT INTO google_connection (account_id, connected, credential, may_create_calendar, change_count)
		VALUES ($1, true, $2, true, 1)`, joao.id, sealed)
	api.sync(t)
	if state := joao.connection(); state.State != "reconectar" || state.CanReconnect {
		t.Errorf("Joao with Maria's credential is %+v", state)
	}
	if len(api.google.Events("ana")) != 0 {
		t.Error("Joao's interview reached Maria's Google account")
	}

	// Another key does not open it either.
	other := newAPIOn(t, api.pool, testConfig("outra chave"))
	maria.api = other
	if state := maria.connection(); state.State != "reconectar" {
		t.Errorf("with another key Maria's connection is %+v", state)
	}
}

func TestRefusalsGoBackToThePortalAndKeepTheConnection(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista técnica", minute(48*time.Hour), 60, saoPaulo)
	maria.connect("ana")
	api.sync(t)

	for code, params := range map[string]url.Values{
		"cancelada":           {"error": {"access_denied"}},
		"sem_permissao":       {"code": {"falso-codigo:bia:sem-agenda"}},
		"google_indisponivel": {"error": {"server_error"}},
		"codigo_recusado":     {"code": {"falso-codigo:ninguem"}},
	} {
		params.Set("state", maria.startConnecting())
		if landed := maria.comeBack(params); landed != portal+"/?erro_google="+code+"#integracoes" {
			t.Errorf("%s landed on %q", code, landed)
		}
	}
	api.google.FailNext("token", http.StatusInternalServerError, "server_error", 1)
	params := url.Values{"state": {maria.startConnecting()}, "code": {"falso-codigo:bia"}}
	if landed := maria.comeBack(params); landed != portal+"/?erro_google=google_indisponivel#integracoes" {
		t.Errorf("Google failing landed on %q", landed)
	}

	api.sync(t)
	if state := maria.connection(); state.State != "conectada" || len(api.google.Calendars("bia")) != 0 || len(api.google.Events("ana")) != 1 {
		t.Errorf("after the refusals the connection is %+v", state)
	}
}

func TestWithoutASessionConnectingGoesBackToThePortal(t *testing.T) {
	stranger := newAPI(t).visitor(t)
	for _, page := range []string{path + "/connect", path + "/callback?state=x&code=y"} {
		if landed := stranger.do(http.MethodGet, page, "").Header.Get("Location"); landed != portal+"/?erro_google=sem_sessao#integracoes" {
			t.Errorf("%s without a session landed on %q", page, landed)
		}
	}
	if response := stranger.do(http.MethodGet, path, ""); response.StatusCode != http.StatusUnauthorized {
		t.Errorf("the connection without a session answered %d", response.StatusCode)
	}
}
