package contact_test

import (
	"net/http"
	"testing"

	"github.com/lucasmarujo/FastApply/backend/internal/contact"
)

const robotPath = "/v1/robo/contatos"

type robotItem struct {
	ID            string `json:"id"`
	ApplicationID string `json:"candidatura_id"`
	Status        string `json:"situacao"`
	Allowed       bool   `json:"autorizado"`
}

func (p *person) ask(credential, applicationID, key string) *http.Response {
	p.t.Helper()
	return p.do(http.MethodPost, robotPath, `{"candidatura_id":"`+applicationID+`"}`, "Authorization", "Bearer "+credential, "Idempotency-Key", key)
}

func (p *person) tell(credential, contactID, result string) *http.Response {
	p.t.Helper()
	return p.do(http.MethodPut, robotPath+"/"+contactID+"/resultado", `{"resultado":"`+result+`"}`, "Authorization", "Bearer "+credential)
}

func wantCode(t *testing.T, response *http.Response, status int, code string) {
	t.Helper()
	if got := want[struct {
		Code string `json:"codigo"`
	}](t, response, status).Code; got != code {
		t.Errorf("codigo = %q, want %q", got, code)
	}
}

func TestRobotReservesSendsOnceAndRecords(t *testing.T) {
	maria := newAPI(t).robotReady(t, "maria", 5)
	applied := maria.apply()

	first := want[robotItem](t, maria.ask(maria.credential, applied, "k1"), http.StatusCreated)
	if !first.Allowed || first.Status != "reservado" || first.ApplicationID != applied {
		t.Fatalf("the first request got %+v", first)
	}
	again := want[robotItem](t, maria.ask(maria.credential, applied, "k1"), http.StatusOK)
	if again.Allowed || again.ID != first.ID {
		t.Errorf("repeating the key got %+v", again)
	}
	for range 2 {
		if got := want[robotItem](t, maria.tell(maria.credential, first.ID, "enviado"), http.StatusOK); got.Status != "enviado" || got.Allowed {
			t.Errorf("recording got %+v", got)
		}
	}
	wantCode(t, maria.tell(maria.credential, first.ID, "nao_enviado"), http.StatusConflict, "conflito")
	if got := maria.history(""); got.Total != 1 || got.Items[0].Status != "enviado" {
		t.Errorf("the history has %+v", got)
	}
}

func TestRobotLearnsWhyItMayNotSend(t *testing.T) {
	maria := newAPI(t).login(t, "maria")
	applied, other := maria.apply(), maria.apply()
	ask := func(applicationID string) *http.Response { return maria.ask(maria.credential, applicationID, newKey()) }

	wantCode(t, ask(applied), http.StatusConflict, "automacao_desligada")
	maria.set(`{"automacao":true}`)
	wantCode(t, ask(applied), http.StatusConflict, "sem_consentimento")
	maria.set(`{"consentimento":true,"limiteDiario":1}`)
	wantCode(t, ask(unknownID), http.StatusNotFound, "nao_encontrado")
	want[robotItem](t, ask(applied), http.StatusCreated)
	wantCode(t, ask(applied), http.StatusConflict, "contato_repetido")
	wantCode(t, ask(other), http.StatusConflict, "teto_diario")
}

func TestOnlyTheRobotThatReservedRecords(t *testing.T) {
	api := newAPI(t)
	maria, joao := api.robotReady(t, "maria", 5), api.robotReady(t, "joao", 5)
	_, second := maria.pair()
	id := maria.reserve(maria.apply())

	wantProblem(t, maria.tell(second, id, "enviado"), http.StatusNotFound)
	wantProblem(t, joao.tell(joao.credential, id, "enviado"), http.StatusNotFound)
	wantCode(t, joao.ask(joao.credential, maria.apply(), newKey()), http.StatusNotFound, "nao_encontrado")
	maria.record(id, contact.Sent)
}

func TestRobotRoutesRefuseWrongRequests(t *testing.T) {
	maria := newAPI(t).robotReady(t, "maria", 5)
	applied := maria.apply()
	id := maria.reserve(maria.apply())
	bearer := []string{"Authorization", "Bearer " + maria.credential}

	wantProblem(t, maria.do(http.MethodPost, robotPath, `{"candidatura_id":"`+applied+`"}`, bearer...), http.StatusBadRequest, "Idempotency-Key")
	wantProblem(t, maria.do(http.MethodPost, robotPath, `{}`, append(bearer, "Idempotency-Key", "k")...), http.StatusUnprocessableEntity, "candidatura_id")
	wantProblem(t, maria.tell(maria.credential, id, "reservado"), http.StatusUnprocessableEntity, "resultado")

	// The person's session does not stand for the robot, and a revoked robot is out at once.
	wantCode(t, maria.do(http.MethodPost, robotPath, `{"candidatura_id":"`+applied+`"}`, "Idempotency-Key", "k"), http.StatusUnauthorized, "robo_nao_pareado")
	if got := maria.do(http.MethodDelete, "/v1/robot-devices/"+maria.robot, ""); got.StatusCode != http.StatusNoContent {
		t.Fatalf("revoking answered %d", got.StatusCode)
	}
	wantCode(t, maria.ask(maria.credential, applied, "k"), http.StatusUnauthorized, "robo_nao_pareado")
	wantCode(t, maria.tell(maria.credential, id, "enviado"), http.StatusUnauthorized, "robo_nao_pareado")
	if got := maria.history(""); got.Total != 1 || got.Items[0].Status != "reservado" {
		t.Errorf("the history has %+v", got)
	}
}

func TestDeletingAnAccountTakesItsRobotsAndContacts(t *testing.T) {
	api := newAPI(t)
	maria := api.robotReady(t, "maria", 5)
	maria.reserve(maria.apply())
	api.exec(t, "DELETE FROM account WHERE id = $1", maria.id)
	var left int
	if err := api.pool.QueryRow(t.Context(), "SELECT (SELECT count(*) FROM robot_device) + (SELECT count(*) FROM recruiter_contact)").Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != 0 {
		t.Errorf("%d rows were left", left)
	}
}
