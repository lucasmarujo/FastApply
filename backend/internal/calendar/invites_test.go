package calendar_test

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/lucasmarujo/FastApply/backend/internal/database/databasetest"
	"github.com/lucasmarujo/FastApply/backend/internal/google"
)

type invite struct {
	ID       string `json:"id"`
	Title    string `json:"titulo"`
	StartsAt int64  `json:"inicio"`
	Minutes  int    `json:"minutos"`
	TimeZone string `json:"fuso"`
}

type confirmed struct {
	interview
	ApplicationID string `json:"candidaturaId"`
	Title         string `json:"titulo"`
	StartsAt      int64  `json:"inicio"`
	Minutes       int    `json:"minutos"`
	TimeZone      string `json:"fuso"`
	Cancelled     bool   `json:"cancelada"`
}

// leaveForInvites opens the page that asks for the invites, and returns the address in Google.
func (p *person) leaveForInvites() *url.URL {
	p.t.Helper()
	target, err := url.Parse(p.do(http.MethodGet, path+"/invites/connect", "").Header.Get("Location"))
	if err != nil {
		p.t.Fatal(err)
	}
	return target
}

// allow goes to Google to also let the FastApply read invites, and returns where the person lands.
func (p *person) allow(code string) string {
	p.t.Helper()
	return p.comeBack(url.Values{"state": {p.leaveForInvites().Query().Get("state")}, "code": {"falso-codigo:" + code}})
}

func (p *person) invites() []invite {
	p.t.Helper()
	return want[[]invite](p.t, p.do(http.MethodGet, path+"/invites", ""), http.StatusOK)
}

func (p *person) inviteTitles() []string {
	p.t.Helper()
	titles := []string{}
	for _, item := range p.invites() {
		titles = append(titles, item.Title)
	}
	return titles
}

func (p *person) confirm(inviteID, applicationID string) *http.Response {
	p.t.Helper()
	return p.do(http.MethodPost, path+"/invites/confirm", toJSON(p.t, map[string]string{"conviteId": inviteID, "candidaturaId": applicationID}))
}

func (p *person) ignore(inviteID string) {
	p.t.Helper()
	if status := p.do(http.MethodPost, path+"/invites/ignore", toJSON(p.t, map[string]string{"conviteId": inviteID})).StatusCode; status != http.StatusNoContent {
		p.t.Fatalf("ignoring answered %d", status)
	}
}

func (p *person) show(id string) confirmed {
	p.t.Helper()
	return want[confirmed](p.t, p.do(http.MethodGet, "/v1/interviews/"+id, ""), http.StatusOK)
}

// follow reads the confirmed invites again, as the API does every 15 minutes.
func (a *testAPI) follow(t *testing.T) {
	t.Helper()
	a.exec(t, `UPDATE google_connection SET invites_check_at = now()`)
	for range 100 {
		if !a.app.Calendar.FollowDue(t.Context()) {
			return
		}
	}
	t.Fatal("the follow never ran out of work")
}

func (a *testAPI) moveInvite(account, id string, start, end time.Time, zone string) {
	a.google.EditEventAsPerson(account, id, map[string]any{
		"start": map[string]any{"dateTime": start.Format(time.RFC3339), "timeZone": zone},
		"end":   map[string]any{"dateTime": end.Format(time.RFC3339), "timeZone": zone},
	})
}

// searching is Maria, with an application, connected to Ana's Google and with the search on.
func searching(t *testing.T) (api *testAPI, maria *person, job string) {
	t.Helper()
	cfg := testConfig("chave de teste")
	cfg.WriteLimit = 100 // some tests confirm more invites than a person does in a minute
	api = newAPIOn(t, databasetest.New(t), cfg)
	maria = api.login(t, "maria")
	job = maria.apply("Tacto", "Dev")
	maria.connect("ana")
	api.sync(t)
	if landed := maria.allow("ana:convites"); landed != portal+"/?google=convites#integracoes" {
		t.Fatalf("allowing landed on %q", landed)
	}
	api.sync(t)
	return api, maria, job
}

func TestTheSearchAsksForOneMorePermissionOnlyWhenTurnedOn(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	if landed := maria.leaveForInvites().String(); landed != portal+"/?erro_google=sem_conexao#integracoes" {
		t.Errorf("without a connection it landed on %q", landed)
	}
	maria.connect("ana")
	api.sync(t)
	if scope := maria.leaveForInvites().Query().Get("scope"); scope != google.Scope+" "+google.InvitesScope {
		t.Errorf("it asks for %q", scope)
	}
}

// Off or refused, nothing is read and the interviews keep going to Google.
func TestWithoutThePermissionNothingIsReadAndTheSendsGoOn(t *testing.T) {
	for name, test := range map[string]struct {
		refuse func(p *person) string
		code   string
	}{
		"never asked": {func(*person) string { return "" }, ""},
		"unticked":    {func(p *person) string { return p.allow("ana") }, "sem_permissao"},
		"cancelled": {func(p *person) string {
			return p.comeBack(url.Values{"state": {p.leaveForInvites().Query().Get("state")}, "error": {"access_denied"}})
		}, "cancelada"},
		"another account": {func(p *person) string { return p.allow("bia:convites") }, "outra_conta"},
	} {
		t.Run(name, func(t *testing.T) {
			api := newAPI(t)
			maria := api.login(t, "maria")
			job := maria.apply("Tacto", "Dev")
			maria.connect("ana")
			api.sync(t)
			api.google.AddInvite("ana", "convite1", "Papo", minute(24*time.Hour), minute(25*time.Hour), saoPaulo, "accepted")
			if landed := test.refuse(maria); test.code != "" && !strings.Contains(landed, "erro_google="+test.code) {
				t.Errorf("it landed on %q, want %s", landed, test.code)
			}
			calls := api.google.Calls()
			for _, status := range []int{
				maria.do(http.MethodGet, path+"/invites", "").StatusCode,
				maria.confirm("convite1", job).StatusCode,
				maria.do(http.MethodPatch, path, `{"lerConvites": true}`).StatusCode,
			} {
				if status != http.StatusConflict {
					t.Errorf("a route answered %d, want 409", status)
				}
			}
			api.follow(t)
			if api.google.Calls() != calls {
				t.Error("Google was called")
			}
			if state := maria.connection(); state.State != "conectada" || state.Invites || state.Granted || !state.Available {
				t.Errorf("the connection is %+v", state)
			}
			maria.schedule(job, "Entrevista", minute(48*time.Hour), 60, saoPaulo)
			api.sync(t)
			api.event(t, "ana", "Entrevista · Tacto")
		})
	}
}

func TestTheSearchShowsOnlyInvitesFromOthers(t *testing.T) {
	api, maria, job := searching(t)
	maria.schedule(job, "Nossa", minute(30*time.Hour), 60, saoPaulo)
	api.sync(t)
	at := func(hours int) time.Time { return minute(time.Duration(hours) * time.Hour) }
	add := func(id, title string, hours int, guest string) {
		api.google.AddInvite("ana", id, title, at(hours), at(hours).Add(45*time.Minute), "Europe/Lisbon", guest)
	}
	add("c1", "  Papo com\n a Ana ", 24, "needsAction")
	add("c2", "Aceita", 48, "accepted")
	add("c3", "Recusada", 49, "declined")
	add("c4", "Dentista", 50, "")
	add("c5", "Longe demais", 24*31, "accepted")
	add("c6", "Já acabou", -5, "accepted")
	add("c7", "", 72, "tentative")
	start := at(60)
	api.google.AddInvite("ana", "c8", "Férias da equipe", start, start.Add(9*time.Hour), saoPaulo, "accepted")
	api.google.AddInvite("ana", strings.Repeat("a", 32), "Movida do FastApply", start, start.Add(time.Hour), saoPaulo, "accepted")
	add("c9", "Dia inteiro", 61, "accepted")
	api.google.EditEventAsPerson("ana", "c9", map[string]any{
		"start": map[string]any{"date": start.Format(time.DateOnly)},
		"end":   map[string]any{"date": start.AddDate(0, 0, 1).Format(time.DateOnly)},
	})

	if got := maria.inviteTitles(); !slices.Equal(got, []string{"Papo com a Ana", "Aceita", "Entrevista"}) {
		t.Fatalf("the search shows %q", got)
	}
	if got, want := maria.invites()[0], (invite{"c1", "Papo com a Ana", at(24).UnixMilli(), 45, "Europe/Lisbon"}); got != want {
		t.Errorf("the first is %+v, want %+v", got, want)
	}
}

func TestAConfirmedInviteIsOneInterviewAndIsNeverSentBack(t *testing.T) {
	api, maria, job := searching(t)
	start := minute(24 * time.Hour)
	api.google.AddInvite("ana", "convite1", "Papo", start, start.Add(time.Hour), "Europe/Lisbon", "accepted")

	first := want[confirmed](t, maria.confirm("convite1", job), http.StatusCreated)
	if first.ApplicationID != job || first.Title != "Papo" || first.StartsAt != start.UnixMilli() || first.Minutes != 60 || first.TimeZone != "Europe/Lisbon" {
		t.Errorf("the interview is %+v", first)
	}
	if again := want[confirmed](t, maria.confirm("convite1", job), http.StatusOK); again != first {
		t.Errorf("confirming again gives %+v, want %+v", again, first)
	}
	if status := maria.confirm("convite1", maria.apply("Nimbus", "Dev")).StatusCode; status != http.StatusConflict {
		t.Errorf("confirming in another application answered %d", status)
	}
	if found := maria.invites(); len(found) != 0 {
		t.Errorf("the confirmed invite is still suggested: %+v", found)
	}

	maria.reschedule(first.interview, "Papo", start.Add(2*time.Hour), 60, saoPaulo)
	api.sync(t)
	maria.act("sync")
	if state := maria.connection(); state.Pending != 0 {
		t.Errorf("the connection is %+v", state)
	}
	if events := api.google.Events("ana"); len(events) != 1 {
		t.Errorf("Google has %d events, want only the invite: %+v", len(events), events)
	}
}

func TestTwoConfirmationsAtOnceMakeOneInterview(t *testing.T) {
	api, maria, job := searching(t)
	api.google.AddInvite("ana", "convite1", "Papo", minute(24*time.Hour), minute(25*time.Hour), saoPaulo, "accepted")
	statuses := make([]int, 6)
	var group sync.WaitGroup
	for n := range statuses {
		group.Go(func() { statuses[n] = maria.confirm("convite1", job).StatusCode })
	}
	group.Wait()
	slices.Sort(statuses)
	if !slices.Equal(statuses, []int{200, 200, 200, 200, 200, 201}) {
		t.Errorf("the answers were %v", statuses)
	}
}

func TestConfirmRefusesWhatItCannotUse(t *testing.T) {
	api, maria, job := searching(t)
	start := minute(24 * time.Hour)
	api.google.AddInvite("ana", "meu", "Dentista", start, start.Add(time.Hour), saoPaulo, "")
	api.google.AddInvite("ana", "convite1", "Papo", start, start.Add(time.Hour), saoPaulo, "accepted")
	joao := api.login(t, "joao")
	for name, test := range map[string]struct {
		invite, application string
		status              int
	}{
		"unknown invite":      {"nenhum", job, http.StatusNotFound},
		"own event":           {"meu", job, http.StatusNotFound},
		"no invite":           {"", job, http.StatusUnprocessableEntity},
		"someone else's job":  {"convite1", joao.apply("Nimbus", "Dev"), http.StatusUnprocessableEntity},
		"unknown application": {"convite1", "x", http.StatusUnprocessableEntity},
	} {
		if status := maria.confirm(test.invite, test.application).StatusCode; status != test.status {
			t.Errorf("%s answered %d, want %d", name, status, test.status)
		}
	}
	body := toJSON(t, map[string]string{"conviteId": "convite1", "candidaturaId": job})
	if status := maria.do(http.MethodPost, path+"/invites/confirm", body, "Origin", "https://outro.example", "Sec-Fetch-Site", "cross-site").StatusCode; status != http.StatusForbidden {
		t.Errorf("another site got %d", status)
	}
}

// Each occurrence of a series has its own id, time and zone.
func TestAChangeMovesOnlyItsOccurrence(t *testing.T) {
	api, maria, job := searching(t)
	start := minute(24 * time.Hour)
	ids := []string{"serie_20270102T100000Z", "serie_20270109T100000Z", "serie_20270116T100000Z"}
	var interviews []confirmed
	for n, id := range ids {
		at := start.AddDate(0, 0, 7*n)
		api.google.AddInvite("ana", id, "Papo semanal", at, at.Add(30*time.Minute), "Europe/Lisbon", "accepted")
		interviews = append(interviews, want[confirmed](t, maria.confirm(id, job), http.StatusCreated))
		if got := interviews[n]; got.StartsAt != at.UnixMilli() || got.TimeZone != "Europe/Lisbon" {
			t.Errorf("occurrence %d is %+v", n, got)
		}
	}
	moved := start.AddDate(0, 0, 8).Add(3 * time.Hour)
	api.moveInvite("ana", ids[1], moved, moved.Add(time.Hour), "America/New_York")
	api.google.DeleteEventAsPerson("ana", ids[2])
	api.follow(t)

	if got := maria.show(interviews[0].ID); got != interviews[0] {
		t.Errorf("the untouched occurrence went to %+v", got)
	}
	if got := maria.show(interviews[1].ID); got.StartsAt != moved.UnixMilli() || got.Minutes != 60 || got.TimeZone != "America/New_York" || got.Cancelled || got.UpdatedAt <= interviews[1].UpdatedAt {
		t.Errorf("the moved occurrence is %+v", got)
	}
	if got := maria.show(interviews[2].ID); !got.Cancelled || got.StartsAt != interviews[2].StartsAt {
		t.Errorf("the cancelled occurrence is %+v", got)
	}
}

func TestWhatThePersonEditedStaysUntilTheInviteChanges(t *testing.T) {
	api, maria, job := searching(t)
	start := minute(24 * time.Hour)
	api.google.AddInvite("ana", "convite1", "Papo", start, start.Add(time.Hour), saoPaulo, "accepted")
	item := want[confirmed](t, maria.confirm("convite1", job), http.StatusCreated)
	edited := maria.reschedule(item.interview, "Com o CTO", start.Add(2*time.Hour), 30, saoPaulo)
	api.follow(t)
	if got := maria.show(item.ID); got.StartsAt != start.Add(2*time.Hour).UnixMilli() || got.UpdatedAt != edited.UpdatedAt {
		t.Errorf("without a change in the invite the interview went to %+v", got)
	}
	api.moveInvite("ana", "convite1", start.Add(5*time.Hour), start.Add(6*time.Hour), saoPaulo)
	api.follow(t)
	if got := maria.show(item.ID); got.StartsAt != start.Add(5*time.Hour).UnixMilli() || got.Title != "Com o CTO" {
		t.Errorf("after the invite moved the interview is %+v", got)
	}

	api.google.DeleteEventAsPerson("ana", "convite1")
	api.follow(t)
	undone := maria.cancel(maria.show(item.ID).interview, false)
	api.follow(t)
	if got := maria.show(item.ID); got.Cancelled || got.UpdatedAt != undone.UpdatedAt {
		t.Errorf("the cancel the person undid came back: %+v", got)
	}
}

func TestTurningTheSearchOffStopsEveryRead(t *testing.T) {
	api, maria, job := searching(t)
	start := minute(24 * time.Hour)
	api.google.AddInvite("ana", "convite1", "Papo", start, start.Add(time.Hour), saoPaulo, "accepted")
	item := want[confirmed](t, maria.confirm("convite1", job), http.StatusCreated)
	if state := maria.adjust(map[string]any{"lerConvites": false}); state.Invites || !state.Granted || !state.Sending {
		t.Errorf("turned off the connection is %+v", state)
	}
	api.google.DeleteEventAsPerson("ana", "convite1")
	api.sync(t)
	calls := api.google.Calls()
	api.follow(t)
	if status := maria.do(http.MethodGet, path+"/invites", "").StatusCode; status != http.StatusConflict || api.google.Calls() != calls {
		t.Errorf("turned off the search answered %d, with %d calls", status, api.google.Calls()-calls)
	}
	if got := maria.show(item.ID); got != item {
		t.Errorf("the interview went to %+v", got)
	}

	// Turning it on again needs no trip to Google, and catches up.
	if state := maria.adjust(map[string]any{"lerConvites": true}); !state.Invites {
		t.Errorf("turned on the connection is %+v", state)
	}
	api.follow(t)
	if !maria.show(item.ID).Cancelled {
		t.Error("the cancel made meanwhile was missed")
	}
}

func TestTurningItOffDuringASearchStopsTheNextPage(t *testing.T) {
	api, maria, _ := searching(t)
	for _, id := range []string{"c1", "c2", "c3", "c4", "c5"} {
		api.google.AddInvite("ana", id, id, minute(24*time.Hour), minute(25*time.Hour), saoPaulo, "accepted")
	}
	calls := api.google.Calls()
	arrived, release := api.google.Hold("list the invites")
	t.Cleanup(release)
	status := make(chan int, 1)
	go func() { status <- maria.do(http.MethodGet, path+"/invites", "").StatusCode }()
	waitFor(t, arrived, "the search never started")
	maria.adjust(map[string]any{"lerConvites": false})
	release()
	if got := <-status; got != http.StatusConflict {
		t.Errorf("the search answered %d", got)
	}
	if got := api.google.Calls() - calls; got != 1 {
		t.Errorf("%d calls, want only the page in flight", got)
	}
}

func TestIgnoredInvitesStayOutAndNothingOfThemIsKept(t *testing.T) {
	api, maria, _ := searching(t)
	start := minute(24 * time.Hour)
	api.google.AddInvite("ana", "serie_1", "Consulta secreta", start, start.Add(time.Hour), saoPaulo, "accepted")
	api.google.AddInvite("ana", "serie_2", "Consulta secreta", start.AddDate(0, 0, 7), start.AddDate(0, 0, 7).Add(time.Hour), saoPaulo, "accepted")
	maria.ignore("serie_1")
	maria.ignore("serie_1")
	if found := maria.invites(); len(found) != 1 || found[0].ID != "serie_2" {
		t.Errorf("after ignoring one the search shows %+v", found)
	}
	for _, table := range []string{"google_ignored_invite", "google_invite", "google_connection", "interview"} {
		var leaks int
		err := api.pool.QueryRow(t.Context(), `SELECT count(*) FROM `+table+` x
			WHERE x::text ILIKE ANY(ARRAY['%secreta%', '%serie\_%', '%recrutador%', '%segredo%'])`).Scan(&leaks)
		if err != nil || leaks != 0 {
			t.Errorf("%s keeps the invites: %d rows, %v", table, leaks, err)
		}
	}
	for _, secret := range []string{"secreta", "serie_", "recrutador", "falso-acesso", "falso-refresh"} {
		if strings.Contains(api.logs.String(), secret) {
			t.Errorf("the log has %q", secret)
		}
	}
}

func TestTwoAccountsDoNotMixTheirInvites(t *testing.T) {
	api, maria, job := searching(t)
	joao := api.login(t, "joao")
	joaoJob := joao.apply("Nimbus", "Dev")
	joao.connect("bia")
	api.sync(t)
	joao.allow("bia:convites")
	api.sync(t)
	start := minute(24 * time.Hour)
	// The same event, with the same id, in both calendars.
	for _, account := range []string{"ana", "bia"} {
		api.google.AddInvite(account, "mesmo", "Dinâmica", start, start.Add(time.Hour), saoPaulo, "accepted")
	}
	api.google.AddInvite("bia", "dabia", "Da Bia", start, start.Add(time.Hour), saoPaulo, "accepted")
	maria.ignore("mesmo")
	if got := maria.inviteTitles(); len(got) != 0 {
		t.Errorf("Maria sees %q", got)
	}
	if got := joao.inviteTitles(); len(got) != 2 {
		t.Errorf("Joao sees %q", got)
	}
	mine := want[confirmed](t, maria.confirm("mesmo", job), http.StatusCreated)
	his := want[confirmed](t, joao.confirm("mesmo", joaoJob), http.StatusCreated)
	api.google.DeleteEventAsPerson("bia", "mesmo")
	api.follow(t)
	if maria.show(mine.ID).Cancelled || !joao.show(his.ID).Cancelled {
		t.Error("the cancel in Bia's calendar reached the wrong interview")
	}
}

// Going to another Google account, where the invite does not exist, must not cancel the interview.
func TestAnotherGoogleAccountLeavesTheInterviewsAlone(t *testing.T) {
	api, maria, job := searching(t)
	start := minute(24 * time.Hour)
	api.google.AddInvite("ana", "convite1", "Papo", start, start.Add(time.Hour), saoPaulo, "accepted")
	item := want[confirmed](t, maria.confirm("convite1", job), http.StatusCreated)
	maria.connect("bia")
	if state := maria.connection(); state.Invites || state.Granted {
		t.Errorf("the new connection reads invites: %+v", state)
	}
	api.sync(t)
	maria.allow("bia:convites")
	api.sync(t)
	api.follow(t)
	if got := maria.show(item.ID); got != item {
		t.Errorf("in the other account the interview went to %+v", got)
	}

	maria.connect("ana")
	api.sync(t)
	maria.allow("ana:convites")
	api.sync(t)
	api.google.DeleteEventAsPerson("ana", "convite1")
	api.follow(t)
	if !maria.show(item.ID).Cancelled {
		t.Error("back in the first account the invite is not followed")
	}
}

func TestWhenGoogleFailsTheSearchSaysSoAndTheFollowTriesLater(t *testing.T) {
	api, maria, job := searching(t)
	start := minute(24 * time.Hour)
	api.google.AddInvite("ana", "convite1", "Papo", start, start.Add(time.Hour), saoPaulo, "accepted")
	item := want[confirmed](t, maria.confirm("convite1", job), http.StatusCreated)
	api.google.FailNext("list the invites", http.StatusServiceUnavailable, "backendError", 1)
	response := maria.do(http.MethodGet, path+"/invites", "")
	if body := readAll(t, response); response.StatusCode != http.StatusServiceUnavailable || !strings.Contains(body, "google_com_falha") {
		t.Errorf("with Google down the search answered %d: %s", response.StatusCode, body)
	}
	api.google.DeleteEventAsPerson("ana", "convite1")
	api.google.FailNext("read the invite", http.StatusTooManyRequests, "rateLimitExceeded", 1)
	api.follow(t)
	if state := maria.connection(); maria.show(item.ID).Cancelled || state.State != "conectada" || state.Failing || !state.Invites {
		t.Errorf("after the failure the connection is %+v", state)
	}
	api.follow(t)
	if !maria.show(item.ID).Cancelled {
		t.Error("the retry missed the cancel")
	}
}

func TestLosingOnlyTheInvitesPermissionKeepsTheSends(t *testing.T) {
	for _, when := range []string{"search", "follow"} {
		t.Run(when, func(t *testing.T) {
			api, maria, job := searching(t)
			api.google.AddInvite("ana", "convite1", "Papo", minute(24*time.Hour), minute(25*time.Hour), saoPaulo, "accepted")
			item := want[confirmed](t, maria.confirm("convite1", job), http.StatusCreated)
			api.google.RevokeInvites("ana")
			if when == "search" {
				maria.do(http.MethodGet, path+"/invites", "")
			} else {
				api.follow(t)
			}
			if state := maria.connection(); state.State != "conectada" || state.Invites || state.Granted {
				t.Errorf("the connection is %+v", state)
			}
			maria.schedule(job, "Entrevista", minute(48*time.Hour), 60, saoPaulo)
			api.sync(t)
			api.event(t, "ana", "Entrevista · Tacto")
			if maria.show(item.ID).Cancelled {
				t.Error("the interview was cancelled")
			}
		})
	}
}

func TestARevokedAccessFoundByTheSearchAsksToReconnect(t *testing.T) {
	api, maria, _ := searching(t)
	api.google.Revoke("ana")
	if status := maria.do(http.MethodGet, path+"/invites", "").StatusCode; status != http.StatusConflict {
		t.Errorf("the search answered %d", status)
	}
	if state := maria.connection(); state.State != "reconectar" {
		t.Errorf("the connection is %+v", state)
	}
}

func TestTheServerCanKeepTheSearchOff(t *testing.T) {
	cfg := testConfig("chave de teste")
	cfg.Google.Invites = false
	api := newAPIOn(t, databasetest.New(t), cfg)
	maria := api.login(t, "maria")
	maria.connect("ana")
	api.sync(t)
	if landed := maria.leaveForInvites().String(); landed != portal+"/?erro_google=indisponivel#integracoes" {
		t.Errorf("it landed on %q", landed)
	}
	for _, status := range []int{
		maria.do(http.MethodGet, path+"/invites", "").StatusCode,
		maria.do(http.MethodPatch, path, `{"lerConvites": true}`).StatusCode,
	} {
		if status != http.StatusServiceUnavailable {
			t.Errorf("a route answered %d, want 503", status)
		}
	}
	if state := maria.connection(); state.Available || state.State != "conectada" {
		t.Errorf("the connection is %+v", state)
	}
}

func TestManyConfirmedInvitesAreReadOnceEachEvenAfterAStop(t *testing.T) {
	api, maria, job := searching(t)
	for n := range 30 {
		id := "convite" + string(rune('A'+n))
		start := minute(time.Duration(24+n) * time.Hour)
		api.google.AddInvite("ana", id, id, start, start.Add(time.Hour), saoPaulo, "accepted")
		want[confirmed](t, maria.confirm(id, job), http.StatusCreated)
	}
	before := len(api.google.Reads())
	api.exec(t, `UPDATE google_connection SET invites_check_at = now()`)
	arrived, release := api.google.Hold("read the invite")
	t.Cleanup(release)
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	done := make(chan struct{})
	go func() {
		defer close(done)
		api.app.Calendar.FollowDue(ctx)
	}()
	waitFor(t, arrived, "the follow never started")
	stop()
	release()
	waitFor(t, done, "the follow never stopped")
	if got := len(api.google.Reads()) - before; got != 1 {
		t.Errorf("after the stop there were %d reads, want the one in flight", got)
	}
	for range 10 {
		if !api.app.Calendar.FollowDue(t.Context()) {
			break
		}
	}
	reads := api.google.Reads()[before:]
	slices.Sort(reads)
	if len(reads) != 30 || len(slices.Compact(reads)) != 30 {
		t.Errorf("%d reads, want each of the 30 once", len(reads))
	}
}
