package auth

import "time"

const (
	sessionCookie   = "fa_sessao"
	stateCookie     = "fa_login_"
	sessionLifetime = 7 * 24 * time.Hour // same as in the CreateSession query
	stateLifetime   = 10 * time.Minute
)
