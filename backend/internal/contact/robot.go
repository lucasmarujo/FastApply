package contact

import (
	"net/http"
	"slices"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

const robotPath = "/v1/robo/contatos"

var results = []string{string(Sent), string(NotSent), string(Failed), string(Unknown)}

type robotResponse struct {
	ID            string `json:"id"`
	ApplicationID string `json:"candidatura_id"`
	Status        string `json:"situacao"`
	Allowed       bool   `json:"autorizado"`
}

func toRobotResponse(row queries.FindContactRow, allowed bool) robotResponse {
	return robotResponse{ID: row.ID, ApplicationID: row.ApplicationID, Status: row.Status, Allowed: allowed}
}

// reserve answers 201 only to the request that may send the e-mail.
func (c *Contacts) reserve(w http.ResponseWriter, r *http.Request, accountID, robotID string) {
	key, ok := request.Key(w, r)
	if !ok {
		return
	}
	body, ok := request.Body(w, r)
	if !ok {
		return
	}
	applicationID, ok := request.Read[string](body, "candidatura_id")
	if !ok {
		request.RefuseFields(w, []problem.Field{{Name: "candidatura_id", Message: "Envie o id da candidatura."}})
		return
	}
	row, allowed, err := c.Reserve(r.Context(), accountID, robotID, applicationID, key)
	if err != nil {
		c.fail(w, r, err)
		return
	}
	status := http.StatusOK
	if allowed {
		status = http.StatusCreated
	}
	request.WriteJSON(w, status, toRobotResponse(row, allowed))
}

func (c *Contacts) record(w http.ResponseWriter, r *http.Request, accountID, robotID string) {
	body, ok := request.Body(w, r)
	if !ok {
		return
	}
	result, _ := request.Read[string](body, "resultado")
	if !slices.Contains(results, result) {
		request.RefuseFields(w, []problem.Field{request.OneOf("resultado", results)})
		return
	}
	row, err := c.Record(r.Context(), accountID, robotID, r.PathValue("id"), Result(result))
	if err != nil {
		c.fail(w, r, err)
		return
	}
	request.WriteJSON(w, http.StatusOK, toRobotResponse(row, false))
}
