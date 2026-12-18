package calendar_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/lucasmarujo/FastApply/backend/internal/config"
	"github.com/lucasmarujo/FastApply/backend/internal/database/databasetest"
)

// Criterion 31: without the Google variables the API starts, says so, and the agenda is unavailable.
func TestWithoutGoogleTheAgendaIsUnavailable(t *testing.T) {
	cfg := testConfig("chave de teste")
	cfg.Google = config.Google{}
	api := newAPIOn(t, databasetest.New(t), cfg)
	if !strings.Contains(api.logs.String(), "Google Agenda desligada") {
		t.Errorf("the start did not warn that the agenda is off: %s", api.logs.String())
	}
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)

	if state := maria.connection(); state.State != "indisponivel" || state.CanReconnect || state.Syncing {
		t.Errorf("without Google the connection is %+v", state)
	}
	writes := map[string]func() *http.Response{
		"adjust":     func() *http.Response { return maria.do(http.MethodPatch, path, `{"lembrete": 60}`) },
		"sync":       func() *http.Response { return maria.post("sync") },
		"disconnect": func() *http.Response { return maria.post("disconnect") },
		"reconnect":  func() *http.Response { return maria.post("reconnect") },
	}
	for name, write := range writes {
		response := write()
		if body := readAll(t, response); response.StatusCode != http.StatusServiceUnavailable || !strings.Contains(body, "google_indisponivel") {
			t.Errorf("%s without Google answered %d: %s", name, response.StatusCode, body)
		}
	}
	if landed := maria.do(http.MethodGet, path+"/connect", "").Header.Get("Location"); landed != portal+"/?erro_google=indisponivel#integracoes" {
		t.Errorf("connecting without Google landed on %q", landed)
	}

	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		api.app.Calendar.Run(context.Background())
	}()
	waitFor(t, stopped, "the sync ran without Google")
}
