package contact

import (
	"fmt"
	"net/http"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

// maxDailyLimit is what Gmail lets a paid account send in a day. Below it, the person decides.
const maxDailyLimit = 2000

type settings struct {
	ContactAutomation bool   `json:"automacao"`
	ContactConsent    bool   `json:"consentimento"`
	ContactDailyLimit int32  `json:"limiteDiario"`
	TimeZone          string `json:"fuso"`
}

func (c *Contacts) showSettings(w http.ResponseWriter, r *http.Request, accountID string) {
	row, err := c.queries.FindContactSettings(r.Context(), accountID)
	if err != nil {
		c.fail(w, r, err)
		return
	}
	request.WriteJSON(w, http.StatusOK, settings(row))
}

// changeSettings saves only the fields that came, so revoking the consent never depends on what else is on the screen.
func (c *Contacts) changeSettings(w http.ResponseWriter, r *http.Request, accountID string) {
	body, ok := request.Body(w, r)
	if !ok {
		return
	}
	var wrong []problem.Field
	change := queries.UpdateContactSettingsParams{
		ID:                accountID,
		ContactAutomation: optional[bool](body, "automacao", "Use true para ligar ou false para desligar.", &wrong),
		ContactConsent:    optional[bool](body, "consentimento", "Use true para consentir ou false para revogar.", &wrong),
	}
	limitMessage := fmt.Sprintf("Use um número inteiro de 1 a %d.", maxDailyLimit)
	change.ContactDailyLimit = optional[int32](body, "limiteDiario", limitMessage, &wrong)
	if limit := change.ContactDailyLimit; limit != nil && (*limit < 1 || *limit > maxDailyLimit) {
		wrong = append(wrong, problem.Field{Name: "limiteDiario", Message: limitMessage})
	}
	const zoneMessage = "Use um fuso IANA, como America/Sao_Paulo."
	change.TimeZone = optional[string](body, "fuso", zoneMessage, &wrong)
	if zone := change.TimeZone; zone != nil && !request.IsZone(*zone) {
		wrong = append(wrong, problem.Field{Name: "fuso", Message: zoneMessage})
	}
	if len(wrong) > 0 {
		request.RefuseFields(w, wrong)
		return
	}
	if (change == queries.UpdateContactSettingsParams{ID: accountID}) {
		// A misspelled field must not look like a revoked consent.
		request.Refuse(w)
		return
	}
	row, err := c.queries.UpdateContactSettings(r.Context(), change)
	if err != nil {
		c.fail(w, r, err)
		return
	}
	request.WriteJSON(w, http.StatusOK, settings(row))
}

// optional is nil when the field did not come, or came wrong.
func optional[T any](body request.Fields, name, message string, wrong *[]problem.Field) *T {
	if _, sent := body[name]; !sent {
		return nil
	}
	value, ok := request.Read[T](body, name)
	if !ok {
		*wrong = append(*wrong, problem.Field{Name: name, Message: message})
		return nil
	}
	return &value
}
