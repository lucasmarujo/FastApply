package contact_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/lucasmarujo/FastApply/backend/internal/contact"
)

func TestSettingsStartOffAndChangeOnlyWhatWasSent(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.login(t, "maria"), api.login(t, "joao")
	standard := settings{false, false, 10, "America/Sao_Paulo"}
	show := func(p *person) settings {
		t.Helper()
		return want[settings](t, p.do(http.MethodGet, settingsPath, ""), http.StatusOK)
	}
	if got := show(maria); got != standard {
		t.Errorf("a new account has %+v", got)
	}
	maria.set(`{"automacao":true,"consentimento":true}`)
	maria.set(`{"limiteDiario":3,"fuso":"Asia/Tokyo"}`)
	if got := maria.set(`{"consentimento":false}`); got != (settings{true, false, 3, "Asia/Tokyo"}) {
		t.Errorf("revoking left %+v", got)
	}
	if got := show(maria); got != (settings{true, false, 3, "Asia/Tokyo"}) {
		t.Errorf("saved %+v", got)
	}
	if got := show(joao); got != standard {
		t.Errorf("another account changed to %+v", got)
	}
}

func TestSettingsRefuseWrongValuesAndSaveNothing(t *testing.T) {
	maria := newAPI(t).login(t, "maria")
	wantProblem(t, maria.do(http.MethodPatch, settingsPath, `{"automacao":1,"consentimento":null,"limiteDiario":1.5,"fuso":3}`),
		http.StatusUnprocessableEntity, "automacao", "consentimento", "limiteDiario", "fuso")
	for _, body := range []string{
		`{"consentimento":true,"limiteDiario":0}`, `{"consentimento":true,"limiteDiario":2001}`, `{"consentimento":true,"limiteDiario":-1}`,
	} {
		wantProblem(t, maria.do(http.MethodPatch, settingsPath, body), http.StatusUnprocessableEntity, "limiteDiario")
	}
	for _, zone := range []string{"", "Local", "Mars/Base", "america/sao_paulo"} {
		wantProblem(t, maria.do(http.MethodPatch, settingsPath, `{"consentimento":true,"fuso":"`+zone+`"}`), http.StatusUnprocessableEntity, "fuso")
	}
	for _, body := range []string{`{}`, `{"consentimeto":false}`, `x`} {
		wantProblem(t, maria.do(http.MethodPatch, settingsPath, body), http.StatusBadRequest)
	}
	if got := want[settings](t, maria.do(http.MethodGet, settingsPath, ""), http.StatusOK); got.Consent {
		t.Error("a refused request gave the consent")
	}
}

func TestRoutesNeedASession(t *testing.T) {
	visitor := &person{t: t, api: newAPI(t)}
	wantProblem(t, visitor.do(http.MethodGet, path, ""), http.StatusUnauthorized)
	wantProblem(t, visitor.do(http.MethodGet, settingsPath, ""), http.StatusUnauthorized)
	wantProblem(t, visitor.do(http.MethodPatch, settingsPath, `{"consentimento":true}`), http.StatusUnauthorized)
}

func TestConsentCannotBeGivenFromAnotherSite(t *testing.T) {
	maria := newAPI(t).login(t, "maria")
	wantProblem(t, maria.do(http.MethodPatch, settingsPath, `{"consentimento":true}`,
		"Origin", "https://outro.test", "Sec-Fetch-Site", "cross-site"), http.StatusForbidden)
	if got := want[settings](t, maria.do(http.MethodGet, settingsPath, ""), http.StatusOK); got.Consent {
		t.Error("another site gave the consent")
	}
}

func TestHistoryPagesByAccountAndApplication(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.robotReady(t, "maria", 10), api.login(t, "joao")
	if got := maria.history(""); got.Items == nil || got.Total != 0 {
		t.Errorf("an empty history is %+v", got)
	}

	retried := maria.apply()
	first := maria.reserve(retried)
	maria.record(first, contact.Failed)
	newest := []string{first}
	for _, applicationID := range []string{maria.apply(), retried, maria.apply(), maria.apply()} {
		newest = append([]string{maria.reserve(applicationID)}, newest...)
	}
	// The same instant for all leaves the order to the id, and no page may repeat or skip one.
	api.exec(t, "UPDATE recruiter_contact SET reserved_at = date_trunc('second', reserved_at)")
	api.exec(t, "UPDATE recruiter_contact SET reserved_at = (SELECT max(reserved_at) FROM recruiter_contact)")

	var seen []string
	for _, query := range []string{"?limite=2", "?limite=2&pagina=2", "?limite=2&pagina=3", "?limite=2&pagina=4"} {
		got := maria.history(query)
		if got.Total != 5 || got.TotalPages != 3 || got.Count != len(got.Items) {
			t.Errorf("%s counted %+v", query, got)
		}
		for _, contact := range got.Items {
			seen = append(seen, contact.ID)
		}
	}
	if !slices.Equal(seen, newest) {
		t.Errorf("the pages show %v, want %v", seen, newest)
	}

	one := maria.history("?candidaturaId=" + retried)
	if one.Total != 2 || one.Items[0].Status != "reservado" || one.Items[1].Status != "falha_confirmada" ||
		one.Items[0].ApplicationID != retried || one.Items[1].ApplicationID != retried {
		t.Errorf("the application's history is %+v", one)
	}
	for _, query := range []string{"", "?candidaturaId=" + retried} {
		if got := joao.history(query); got.Total != 0 || len(got.Items) != 0 {
			t.Errorf("another account reads %q: %+v", query, got)
		}
	}
	wantProblem(t, maria.do(http.MethodGet, path+"?candidaturaId=x&pagina=0&limite=101", ""), http.StatusBadRequest,
		"candidaturaId", "pagina", "limite")
}
