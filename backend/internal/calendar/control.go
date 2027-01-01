package calendar

import (
	"net/http"
	"time"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

// syncWait is how long the Sync button waits for its pass, so the answer comes within 10 s.
const syncWait = 8 * time.Second

var (
	errReconnect = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "O Google recusou o acesso: conecte de novo pelo Google."}
	errPaused    = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "O envio das entrevistas está pausado: ligue-o antes."}
	errNoAccess  = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: "Não há acesso guardado que sirva: conecte pelo Google."}
)

// syncNow is the Sync button: one pass now, even during the wait after a failure, with the refused events tried
// again. It waits for that pass up to syncWait; what is left goes on in the background.
func (c *Calendar) syncNow(w http.ResponseWriter, r *http.Request, accountID string) {
	if !c.enabled() {
		request.Fail(w, r, c.log, errUnavailable)
		return
	}
	changed, err := c.queries.RequestGoogleSync(r.Context(), queries.RequestGoogleSyncParams{AccountID: accountID, KeyID: c.sealer.keyID})
	if err == nil && changed == 0 {
		err = c.whyNot(r, accountID)
	}
	if err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	done := make(chan struct{})
	started := c.startPass(func() {
		defer close(done)
		c.syncAccount(c.life, accountID, true)
		c.Wake()
		c.wakeChecks()
	})
	if !started {
		close(done) // the API is stopping
	}
	select {
	case <-done:
	case <-time.After(syncWait):
	case <-r.Context().Done():
	}
	c.show(w, r, accountID)
}

// startPass runs a pass for the Sync button unless Run has begun to stop, so Run waits for every pass it lets in.
func (c *Calendar) startPass(pass func()) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.stopped {
		return false
	}
	c.passes.Go(pass)
	return true
}

// whyNot says why the connection cannot sync now.
func (c *Calendar) whyNot(r *http.Request, accountID string) error {
	state, err := c.describe(r, accountID)
	switch {
	case err != nil:
		return err
	case state.State == stateReconnect:
		return errReconnect
	case state.State == stateDisconnected:
		return errDisconnected
	default:
		return errPaused
	}
}

// disconnect stops sending and leaves the events in Google. The credential and Google's permission stay, so
// reconnecting needs no trip to Google; the permission is removed in the Google account.
func (c *Calendar) disconnect(w http.ResponseWriter, r *http.Request, accountID string) {
	if !c.enabled() {
		request.Fail(w, r, c.log, errUnavailable)
		return
	}
	if err := c.queries.DisconnectGoogle(r.Context(), accountID); err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	c.show(w, r, accountID)
}

// reconnect uses the credential kept at disconnect, and goes back to the calendar the account already has.
func (c *Calendar) reconnect(w http.ResponseWriter, r *http.Request, accountID string) {
	if !c.enabled() {
		request.Fail(w, r, c.log, errUnavailable)
		return
	}
	changed, err := c.queries.ReconnectGoogle(r.Context(), queries.ReconnectGoogleParams{AccountID: accountID, KeyID: c.sealer.keyID})
	if err == nil && changed == 0 {
		err = errNoAccess // none kept, Google refused it, or another key sealed it
	}
	if err != nil {
		request.Fail(w, r, c.log, err)
		return
	}
	c.Wake()
	c.show(w, r, accountID)
}
