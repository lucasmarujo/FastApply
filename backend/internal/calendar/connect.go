package calendar

import (
	"context"
	"crypto/rand"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/google"
)

const (
	attemptCookie   = "fa_google_"
	attemptLifetime = 10 * time.Minute
	// Together they stay under the server's write timeout, so the person always gets an answer.
	exchangeTimeout = 8 * time.Second
	saveTimeout     = 4 * time.Second
)

// result is the code the portal receives in erro_google.
type result string

const (
	resultConnected    result = ""
	resultNoSession    result = "sem_sessao"
	resultInvalid      result = "pedido_invalido"
	resultCancelled    result = "cancelada"
	resultNoPermission result = "sem_permissao"
	resultCodeRefused  result = "codigo_recusado"
	resultGoogleDown   result = "google_indisponivel"
	resultUnavailable  result = "indisponivel"
	resultInternal     result = "erro_interno"
	resultNotConnected result = "sem_conexao"
	resultOtherAccount result = "outra_conta"

	// resultInvites is the other success.
	resultInvites result = "convites"
)

// connect sends the person to Google. The attempt is tied to this browser and to this FastApply account.
func (c *Calendar) connect(w http.ResponseWriter, r *http.Request, accountID string) {
	switch {
	case !c.enabled():
		c.back(w, r, resultUnavailable)
	case accountID == "":
		c.back(w, r, resultNoSession)
	default:
		state := rand.Text()
		c.cookies.SetAttempt(w, attemptCookie, state, attempt(state, accountID), attemptLifetime)
		http.Redirect(w, r, c.google.AuthorizeURL(state), http.StatusFound)
	}
}

func attempt(state, accountID string) string { return state + "|" + accountID }

func (c *Calendar) callback(w http.ResponseWriter, r *http.Request, accountID string) {
	outcome := c.finish(w, r, accountID)
	if outcome != resultConnected && outcome != resultInvites {
		c.log.InfoContext(r.Context(), "conexão com o Google não feita", "motivo", outcome)
	}
	c.back(w, r, outcome)
}

func (c *Calendar) finish(w http.ResponseWriter, r *http.Request, accountID string) result {
	query := r.URL.Query()
	switch {
	case !c.enabled():
		return resultUnavailable
	case accountID == "":
		return resultNoSession
	// The return only counts in the browser and the account that left: nobody can link their Google account to someone else's.
	case !c.cookies.TakeAttempt(w, r, attemptCookie, query.Get("state"), attempt(query.Get("state"), accountID)):
		return resultInvalid
	case query.Get("error") == "access_denied":
		return resultCancelled
	case query.Get("error") != "":
		return resultGoogleDown
	case query.Get("code") == "":
		return resultInvalid
	}

	if strings.HasPrefix(query.Get("state"), invitesAttempt) {
		return c.finishInvites(r, accountID, query.Get("code"))
	}

	ctx, cancel := context.WithTimeout(r.Context(), exchangeTimeout)
	defer cancel()
	refresh, err := c.google.Exchange(ctx, query.Get("code"), google.Scope)
	switch {
	case errors.Is(err, google.ErrScopeDenied):
		return resultNoPermission
	case errors.Is(err, google.ErrCodeRefused):
		return resultCodeRefused
	case err != nil:
		c.log.WarnContext(r.Context(), "o Google não deu a credencial", "erro", err.Error())
		return resultGoogleDown
	}

	ctx, cancel = context.WithTimeout(r.Context(), saveTimeout)
	defer cancel()
	err = c.queries.SaveGoogleConnection(ctx, queries.SaveGoogleConnectionParams{
		AccountID:  accountID,
		Credential: c.sealer.seal(accountID, refresh),
	})
	if err != nil {
		c.log.ErrorContext(r.Context(), "a conexão com o Google não foi salva", "erro", err.Error())
		return resultInternal
	}
	c.Wake()
	return resultConnected
}

// back returns to the portal's integrations screen, with the outcome.
func (c *Calendar) back(w http.ResponseWriter, r *http.Request, outcome result) {
	target := *c.portal
	target.Path = "/"
	switch outcome {
	case resultConnected:
		target.RawQuery = url.Values{"google": {"conectada"}}.Encode()
	case resultInvites:
		target.RawQuery = url.Values{"google": {"convites"}}.Encode()
	default:
		target.RawQuery = url.Values{"erro_google": {string(outcome)}}.Encode()
	}
	target.Fragment = "integracoes"
	http.Redirect(w, r, target.String(), http.StatusFound)
}
