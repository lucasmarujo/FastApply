package calendar_test

import (
	"html"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"
)

var link = regexp.MustCompile(`<a href="([^"]+)">([^<]+)</a>`)

// Criterion 34: a developer picks an account, refuses or leaves out the permission, and sees what was sent.
func TestTheFakeGooglePagesLetADeveloperTryEveryAnswer(t *testing.T) {
	api := newAPI(t)
	maria := api.login(t, "maria")
	maria.schedule(maria.apply("Tacto", "Dev"), "Entrevista", minute(48*time.Hour), 60, saoPaulo)

	consent := func() map[string]string {
		start := maria.do(http.MethodGet, path+"/connect", "").Header.Get("Location")
		target, err := url.Parse(start)
		if err != nil {
			t.Fatal(err)
		}
		page := readAll(t, maria.do(http.MethodGet, target.RequestURI(), ""))
		choices := map[string]string{}
		for _, match := range link.FindAllStringSubmatch(page, -1) {
			choices[html.UnescapeString(match[2])] = html.UnescapeString(match[1])
		}
		return choices
	}
	choose := func(label string) string {
		target, ok := consent()[label]
		if !ok {
			t.Fatalf("the consent page has no %q", label)
		}
		address, err := url.Parse(target)
		if err != nil {
			t.Fatal(err)
		}
		return maria.do(http.MethodGet, address.RequestURI(), "").Header.Get("Location")
	}

	choices := consent()
	for _, label := range []string{
		"Permitir como ana@exemplo.test", "Permitir como bia@exemplo.test",
		"Entrar como ana@exemplo.test, sem marcar a agenda", "Entrar como bia@exemplo.test, sem marcar a agenda", "Cancelar",
	} {
		if _, ok := choices[label]; !ok {
			t.Errorf("the consent page has no %q: %v", label, choices)
		}
	}
	if landed := choose("Cancelar"); landed != portal+"/?erro_google=cancelada#integracoes" {
		t.Errorf("cancelling landed on %q", landed)
	}
	if landed := choose("Entrar como ana@exemplo.test, sem marcar a agenda"); landed != portal+"/?erro_google=sem_permissao#integracoes" {
		t.Errorf("leaving out the permission landed on %q", landed)
	}
	if landed := choose("Permitir como bia@exemplo.test"); landed != portal+"/?google=conectada#integracoes" {
		t.Errorf("allowing landed on %q", landed)
	}
	api.sync(t)

	agenda := readAll(t, maria.do(http.MethodGet, "/v1/dev/google/agenda", ""))
	bia := agenda[strings.Index(agenda, "bia@exemplo.test"):]
	if !strings.Contains(bia, "Entrevista · Tacto") || strings.Contains(agenda[:strings.Index(agenda, "bia@exemplo.test")], "Entrevista") {
		t.Errorf("the agenda page does not show the event under bia: %s", agenda)
	}
}
