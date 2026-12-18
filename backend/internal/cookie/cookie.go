// Package cookie writes the API's cookies, and the one-use cookies that tie a return from Discord or Google to the browser that left.
package cookie

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"net/http"
	"time"
)

// maxStateLength keeps a forged state from costing anything to check.
const maxStateLength = 100

type Jar struct{ Secure bool }

// name adds the prefix that stops a sibling subdomain from planting the cookie. Browsers only accept it over HTTPS.
func (j Jar) name(base string) string {
	if j.Secure {
		return "__Host-" + base
	}
	return base
}

func (j Jar) Set(w http.ResponseWriter, base, value string, lifetime time.Duration) {
	j.write(w, base, value, int(lifetime.Seconds()))
}

func (j Jar) Clear(w http.ResponseWriter, base string) {
	j.write(w, base, "", -1)
}

func (j Jar) write(w http.ResponseWriter, base, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name:     j.name(base),
		Value:    value,
		Path:     "/",
		MaxAge:   maxAge,
		Secure:   j.Secure,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})
}

func (j Jar) Get(r *http.Request, base string) (string, bool) {
	cookie, err := r.Cookie(j.name(base))
	if err != nil || cookie.Value == "" {
		return "", false
	}
	return cookie.Value, true
}

// SetAttempt remembers an attempt that leaves for another site and comes back with this state.
func (j Jar) SetAttempt(w http.ResponseWriter, prefix, state, value string, lifetime time.Duration) {
	j.Set(w, attemptCookie(prefix, state), value, lifetime)
}

// TakeAttempt reports whether this browser started the attempt with this value, and consumes the attempt.
func (j Jar) TakeAttempt(w http.ResponseWriter, r *http.Request, prefix, state, want string) bool {
	if state == "" || len(state) > maxStateLength {
		return false
	}
	value, ok := j.Get(r, attemptCookie(prefix, state))
	if !ok {
		return false
	}
	j.Clear(w, attemptCookie(prefix, state))
	return subtle.ConstantTimeCompare([]byte(value), []byte(want)) == 1
}

// Each attempt has its own cookie, so two open tabs do not invalidate each other.
func attemptCookie(prefix, state string) string {
	sum := sha256.Sum256([]byte(state))
	return prefix + hex.EncodeToString(sum[:8])
}
