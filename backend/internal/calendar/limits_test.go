package calendar_test

import (
	"net/http"
	"testing"

	"github.com/lucasmarujo/FastApply/backend/internal/database/databasetest"
)

// The Google pages count like every other route: within the account's limit, and cookies of unknown
// sessions by origin, refused before the database once they pass the limit.
func TestTheGooglePagesCountAgainstTheLimits(t *testing.T) {
	cfg := testConfig("chave de teste")
	cfg.ReadLimit = 3
	api := newAPIOn(t, databasetest.New(t), cfg)
	maria := api.login(t, "maria") // reads her account once
	for i := range 2 {
		if status := maria.do(http.MethodGet, path+"/connect", "").StatusCode; status != http.StatusFound {
			t.Fatalf("visit %d answered %d", i+1, status)
		}
	}
	if response := maria.do(http.MethodGet, path+"/connect", ""); response.StatusCode != http.StatusTooManyRequests || response.Header.Get("Retry-After") == "" {
		t.Errorf("past the limit connect answered %d", response.StatusCode)
	}
	if status := maria.do(http.MethodGet, path, "").StatusCode; status != http.StatusTooManyRequests {
		t.Errorf("past the limit the connection answered %d", status)
	}

	stranger := api.visitor(t)
	cookie := "fa_sessao=inventada"
	for i := range 3 {
		landed := stranger.do(http.MethodGet, path+"/callback?state=x&code=y", "", "Cookie", cookie).Header.Get("Location")
		if landed != portal+"/?erro_google=sem_sessao#integracoes" {
			t.Fatalf("unknown session %d landed on %q", i+1, landed)
		}
	}
	if status := stranger.do(http.MethodGet, path+"/callback?state=x&code=y", "", "Cookie", cookie).StatusCode; status != http.StatusTooManyRequests {
		t.Errorf("past the limit an unknown session answered %d", status)
	}
}
