// Package google talks to Google's OAuth and Calendar API, and has a fake of both for development and tests.
package google

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

// Scope only reaches the calendars the app creates, never the person's other ones.
const Scope = "https://www.googleapis.com/auth/calendar.app.created"

const (
	// CallTimeout is how long one call to Google may take.
	CallTimeout = 10 * time.Second
	maxResponse = 1 << 20
)

// The errors carry only what is safe to log: the operation, the status and Google's reason.
var (
	ErrCodeRefused = errors.New("google refused the code")
	ErrScopeDenied = errors.New("the calendar permission was not granted")
	ErrRevoked     = errors.New("google refused the credential")
	ErrUnavailable = errors.New("google unavailable")
	ErrNotFound    = errors.New("not found in google")
	ErrDuplicate   = errors.New("the id is already used")
	ErrForbidden   = errors.New("google forbids the call")
	ErrRefused     = errors.New("google refused the request")
)

// Endpoints are Google's addresses, or the fake's.
type Endpoints struct {
	Authorize string
	Token     string
	API       string
}

var real = Endpoints{
	Authorize: "https://accounts.google.com/o/oauth2/v2/auth",
	Token:     "https://oauth2.googleapis.com/token",
	API:       "https://www.googleapis.com/calendar/v3",
}

type Client struct {
	clientID     string
	clientSecret string
	callbackURL  string
	endpoints    Endpoints
	http         *http.Client
}

func NewClient(clientID, clientSecret string, callbackURL *url.URL) *Client {
	return &Client{clientID, clientSecret, callbackURL.String(), real, &http.Client{}}
}

// AuthorizeURL always shows the consent and the account chooser: the person may be switching accounts,
// and Google only gives a credential that lasts when it asks for consent.
func (c *Client) AuthorizeURL(state string) string { return c.authorizeURL(state, Scope) }

// AuthorizeInvitesURL also asks to read invites. It names the first permission too, so the new credential does both.
func (c *Client) AuthorizeInvitesURL(state string) string {
	return c.authorizeURL(state, Scope+" "+InvitesScope)
}

func (c *Client) authorizeURL(state, scope string) string {
	return c.endpoints.Authorize + "?" + url.Values{
		"client_id":     {c.clientID},
		"redirect_uri":  {c.callbackURL},
		"response_type": {"code"},
		"scope":         {scope},
		"access_type":   {"offline"},
		"prompt":        {"consent select_account"},
		"state":         {state},
	}.Encode()
}

type tokenAnswer struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	Scope        string `json:"scope"`
}

// Exchange returns the credential that lasts, after checking that the person granted every one of the scopes.
func (c *Client) Exchange(ctx context.Context, code string, scopes ...string) (refreshToken string, err error) {
	answer, err := c.token(ctx, "exchange the code", url.Values{
		"grant_type":   {"authorization_code"},
		"code":         {code},
		"redirect_uri": {c.callbackURL},
	})
	if errors.Is(err, ErrRevoked) {
		return "", fmt.Errorf("%w: %w", ErrCodeRefused, err)
	}
	if err != nil {
		return "", err
	}
	granted := strings.Fields(answer.Scope)
	for _, scope := range scopes {
		if !slices.Contains(granted, scope) {
			return "", ErrScopeDenied
		}
	}
	if answer.RefreshToken == "" {
		return "", fmt.Errorf("%w: exchange the code: no refresh token", ErrUnavailable)
	}
	return answer.RefreshToken, nil
}

// Open gets an access token, which lives only in memory for one sync.
func (c *Client) Open(ctx context.Context, refreshToken string) (*Session, error) {
	answer, err := c.token(ctx, "refresh the token", url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {refreshToken},
	})
	if err != nil {
		return nil, err
	}
	if answer.AccessToken == "" {
		return nil, fmt.Errorf("%w: refresh the token: no access token", ErrUnavailable)
	}
	return &Session{c, answer.AccessToken}, nil
}

func (c *Client) token(ctx context.Context, op string, form url.Values) (tokenAnswer, error) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), CallTimeout)
	defer cancel()
	form.Set("client_id", c.clientID)
	form.Set("client_secret", c.clientSecret)
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoints.Token, strings.NewReader(form.Encode()))
	if err != nil {
		return tokenAnswer{}, fmt.Errorf("%w: %s", ErrUnavailable, op)
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var answer tokenAnswer
	status, body, err := c.send(request, op)
	if err != nil {
		return answer, err
	}
	if status != http.StatusOK {
		var refusal struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(body, &refusal)
		// invalid_client and the rest are our own configuration, and must not be blamed on the person.
		if refusal.Error == "invalid_grant" {
			return answer, fmt.Errorf("%w: %s: status %d, invalid_grant", ErrRevoked, op, status)
		}
		return answer, fmt.Errorf("%w: %s: status %d, %s", ErrUnavailable, op, status, safe(refusal.Error))
	}
	if err := json.Unmarshal(body, &answer); err != nil {
		return answer, fmt.Errorf("%w: %s: the answer is not the expected JSON", ErrUnavailable, op)
	}
	return answer, nil
}

// send never returns the address, which holds calendar and event ids, nor the body.
func (c *Client) send(request *http.Request, op string) (status int, body []byte, err error) {
	response, err := c.http.Do(request)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return 0, nil, fmt.Errorf("%w: %s: %v", ErrUnavailable, op, err)
	}
	defer func() { _ = response.Body.Close() }()
	body, err = io.ReadAll(io.LimitReader(response.Body, maxResponse))
	if err != nil {
		return 0, nil, fmt.Errorf("%w: %s: reading the answer", ErrUnavailable, op)
	}
	return response.StatusCode, body, nil
}

// Session calls the Calendar API with one access token.
type Session struct {
	client *Client
	token  string
}

// CreateCalendar returns the id Google gave the new calendar.
func (s *Session) CreateCalendar(ctx context.Context, summary, description string) (string, error) {
	var created struct {
		ID string `json:"id"`
	}
	body := map[string]any{"summary": summary, "description": description}
	if err := s.call(ctx, "create the calendar", http.MethodPost, "/calendars", nil, body, &created); err != nil {
		return "", err
	}
	if created.ID == "" {
		return "", fmt.Errorf("%w: create the calendar: no id", ErrUnavailable)
	}
	return created.ID, nil
}

// CheckCalendar returns ErrNotFound when the calendar was deleted or belongs to another Google account.
func (s *Session) CheckCalendar(ctx context.Context, calendarID string) error {
	return s.call(ctx, "read the calendar", http.MethodGet, "/calendars/"+url.PathEscape(calendarID), nil, nil, nil)
}

// GetEvent returns the event as Google has it, deleted ones included, with status "cancelled".
func (s *Session) GetEvent(ctx context.Context, calendarID, eventID string) (map[string]any, error) {
	var event map[string]any
	err := s.call(ctx, "read the event", http.MethodGet, eventPath(calendarID, eventID), nil, nil, &event)
	return event, err
}

// InsertEvent creates the event with the id in it, and sends nobody an email.
func (s *Session) InsertEvent(ctx context.Context, calendarID string, event map[string]any) error {
	path := "/calendars/" + url.PathEscape(calendarID) + "/events"
	return s.call(ctx, "create the event", http.MethodPost, path, quiet, event, nil)
}

// UpdateEvent replaces the whole event, and sends nobody an email.
func (s *Session) UpdateEvent(ctx context.Context, calendarID, eventID string, event map[string]any) error {
	return s.call(ctx, "change the event", http.MethodPut, eventPath(calendarID, eventID), quiet, event, nil)
}

// DeleteEvent returns ErrNotFound when the event or its calendar is already gone.
func (s *Session) DeleteEvent(ctx context.Context, calendarID, eventID string) error {
	return s.call(ctx, "delete the event", http.MethodDelete, eventPath(calendarID, eventID), quiet, nil, nil)
}

var quiet = url.Values{"sendUpdates": {"none"}}

func eventPath(calendarID, eventID string) string {
	return "/calendars/" + url.PathEscape(calendarID) + "/events/" + url.PathEscape(eventID)
}

func (s *Session) call(ctx context.Context, op, method, path string, query url.Values, body, answer any) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), CallTimeout)
	defer cancel()
	var reader io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return fmt.Errorf("%w: %s: encoding the request", ErrRefused, op)
		}
		reader = bytes.NewReader(encoded)
	}
	target := s.client.endpoints.API + path
	if query != nil {
		target += "?" + query.Encode()
	}
	request, err := http.NewRequestWithContext(ctx, method, target, reader)
	if err != nil {
		return fmt.Errorf("%w: %s", ErrUnavailable, op)
	}
	request.Header.Set("Authorization", "Bearer "+s.token)
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	status, raw, err := s.client.send(request, op)
	if err != nil {
		return err
	}
	if status >= 200 && status < 300 {
		if answer != nil && json.Unmarshal(raw, answer) != nil {
			return fmt.Errorf("%w: %s: the answer is not the expected JSON", ErrUnavailable, op)
		}
		return nil
	}
	reason := reasonOf(raw)
	return fmt.Errorf("%w: %s: status %d, %s", classify(status, reason), op, status, safe(reason))
}

var permissionReasons = []string{"forbidden", "insufficientPermissions", "requiredAccessLevel", "forbiddenForNonOrganizer"}

// classify follows Google's guide to Calendar errors.
func classify(status int, reason string) error {
	switch {
	case status == http.StatusBadRequest:
		return ErrRefused
	case status == http.StatusForbidden && slices.Contains(permissionReasons, reason):
		return ErrForbidden
	case status == http.StatusNotFound || status == http.StatusGone:
		return ErrNotFound
	case status == http.StatusConflict:
		return ErrDuplicate
	default:
		// 401 is an access token that expired mid-sync; a revoked credential shows on the next refresh.
		return ErrUnavailable
	}
}

func reasonOf(body []byte) string {
	var answer struct {
		Error struct {
			Errors []struct {
				Reason string `json:"reason"`
			} `json:"errors"`
		} `json:"error"`
	}
	if json.Unmarshal(body, &answer) == nil && len(answer.Error.Errors) > 0 {
		return answer.Error.Errors[0].Reason
	}
	return ""
}

// safe keeps only the letters of a reason, so nothing else Google echoes reaches the log.
func safe(reason string) string {
	if reason == "" {
		return "no reason"
	}
	return strings.Map(func(r rune) rune {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r == '_' {
			return r
		}
		return -1
	}, reason)
}
