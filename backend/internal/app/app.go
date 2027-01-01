// Package app wires the API together from its configuration.
package app

import (
	"log/slog"
	"net"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lucasmarujo/FastApply/backend/internal/application"
	"github.com/lucasmarujo/FastApply/backend/internal/auth"
	"github.com/lucasmarujo/FastApply/backend/internal/calendar"
	"github.com/lucasmarujo/FastApply/backend/internal/config"
	"github.com/lucasmarujo/FastApply/backend/internal/contact"
	"github.com/lucasmarujo/FastApply/backend/internal/discord"
	"github.com/lucasmarujo/FastApply/backend/internal/docs"
	"github.com/lucasmarujo/FastApply/backend/internal/google"
	"github.com/lucasmarujo/FastApply/backend/internal/interview"
	"github.com/lucasmarujo/FastApply/backend/internal/keyring"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/profile"
	"github.com/lucasmarujo/FastApply/backend/internal/servidor"
)

// App is the API's routes and the work it does in the background.
type App struct {
	Routes   []servidor.Route
	Calendar *calendar.Calendar
	// FakeGoogle is set when GOOGLE_FALSO is on, so tests can look inside it.
	FakeGoogle *google.Fake
}

func Routes(cfg config.Config, pool *pgxpool.Pool, log *slog.Logger) []servidor.Route {
	return New(cfg, pool, log).Routes
}

func New(cfg config.Config, pool *pgxpool.Pool, log *slog.Logger) *App {
	authConfig := auth.Config{
		PublicURL: cfg.PublicURL,
		PortalURL: cfg.PortalURL,
		Proxies:   cfg.Proxies,
		Limits:    auth.Limits{Reads: cfg.ReadLimit, Writes: cfg.WriteLimit},
	}
	callbackURL := cfg.PublicURL.JoinPath(auth.CallbackPath)
	app := &App{}
	app.Calendar = newCalendar(cfg, pool, log, app)

	if !cfg.Discord.Fake {
		client := discord.NewClient(cfg.Discord.ClientID, cfg.Discord.ClientSecret, cfg.Discord.ServerID, callbackURL)
		app.Routes = append(accountRoutes(authConfig, client, pool, cfg.DataKeys, log, app.Calendar), app.fakeGooglePages()...)
		app.Routes = append(app.Routes, docs.Routes()...)
		return app
	}

	fake := discord.NewFake(cfg.PublicURL, callbackURL)
	pattern, page := fake.Page()
	routes := accountRoutes(authConfig, fake, pool, cfg.DataKeys, log, app.Calendar)
	routes = append(routes, servidor.Route{Pattern: pattern, Handler: page})
	for i := range routes {
		routes[i].Handler = localOnly(routes[i].Handler)
	}
	app.Routes = append(append(routes, app.fakeGooglePages()...), docs.Routes()...)
	return app
}

// newCalendar runs without Google when none of its variables is set.
func newCalendar(cfg config.Config, pool *pgxpool.Pool, log *slog.Logger, app *App) *calendar.Calendar {
	calendarConfig := calendar.Config{Key: cfg.Google.Key, PortalURL: cfg.PortalURL, Secure: cfg.PublicURL.Scheme == "https"}
	callbackURL := cfg.PublicURL.JoinPath(calendar.CallbackPath)
	switch {
	case cfg.Google.Fake:
		log.Warn("Google de mentira ligado: use só para desenvolver")
		app.FakeGoogle = google.NewFake(cfg.PublicURL, callbackURL)
		calendarConfig.Client = app.FakeGoogle.Client()
	case cfg.Google.Enabled:
		calendarConfig.Client = google.NewClient(cfg.Google.ClientID, cfg.Google.ClientSecret, callbackURL)
	default:
		log.Warn("Google Agenda desligada: faltam as variáveis do Google")
	}
	c, err := calendar.New(calendarConfig, pool, log)
	if err != nil {
		panic(err) // the configuration only lets a 32-byte key through
	}
	return c
}

// fakeGooglePages are the fake's consent screen and calendars, only on local addresses.
func (a *App) fakeGooglePages() []servidor.Route {
	if a.FakeGoogle == nil {
		return nil
	}
	var routes []servidor.Route
	for pattern, page := range a.FakeGoogle.Pages() {
		routes = append(routes, servidor.Route{Pattern: pattern, Handler: localOnly(page)})
	}
	return routes
}

// accountRoutes are the ones that log a person in or need them logged in.
func accountRoutes(cfg auth.Config, provider auth.Provider, pool *pgxpool.Pool, keys *keyring.Keyring, log *slog.Logger, cal *calendar.Calendar) []servidor.Route {
	login := auth.New(cfg, provider, pool, log)
	routes := append(login.Routes(), application.New(pool, login.Protect, log).Routes()...)
	routes = append(routes, interview.New(pool, login.Protect, log).Routes()...)
	routes = append(routes, contact.New(pool, login.Protect, login.ProtectRobot, log).Routes()...)
	routes = append(routes, profile.New(pool, keys, login.Protect, log).Routes()...)
	return append(routes, cal.Routes(login.Protect, login.Visit)...)
}

// localOnly keeps a tunnel or a forwarded port from exposing a fake, where anyone gets in.
func localOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			host = r.Host
		}
		if !config.IsLocalHost(host) {
			problem.Write(w, http.StatusForbidden, problem.OriginRefused, "O Discord e o Google de mentira só atendem em localhost ou 127.0.0.1.")
			return
		}
		next.ServeHTTP(w, r)
	})
}
