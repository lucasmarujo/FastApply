package google

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"html/template"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	fakePath       = "/v1/dev/google"
	fakeAgendaPath = fakePath + "/agenda"
	fakeHost       = "http://google.falso"
	fakeClientID   = "falso-cliente"
	fakeSecret     = "falso-segredo"
	fakeCode       = "falso-codigo:"
	fakeRefresh    = "falso-refresh:"
	fakeAccess     = "falso-acesso:"
	// noCalendar is the code of a person who unticked the calendar on the consent screen.
	noCalendar = ":sem-agenda"
	// withInvites is the code of a person who also let the app read their own calendar.
	withInvites = ":convites"
	// fakePage makes every list come in pages, however many events the API asks for.
	fakePage = 2
)

// FakeAccounts are the Google accounts the fake knows.
var FakeAccounts = []string{"ana", "bia"}

// eventIDPattern holds Google's characters; the length, from 5 to 1024, is checked apart.
var eventIDPattern = regexp.MustCompile(`^[a-v0-9]+$`)

// Fake stands in for Google on a developer's machine and in tests. It keeps everything in memory,
// answers with Google's statuses and reasons, and never calls out.
type Fake struct {
	publicURL   *url.URL
	callbackURL *url.URL

	mu       sync.Mutex
	accounts map[string]*fakeAccount
	issued   int
	calls    int
	loud     int
	reads    []string
	failures []fakeFailure
	holds    []*fakeHold
}

type fakeHold struct {
	op       string
	arrived  chan struct{}
	released chan struct{}
}

type fakeAccount struct {
	refreshTokens map[string]bool
	// noInvites is the person taking back only the permission to read their own calendar.
	noInvites bool
	calendars []*fakeCalendar
}

type fakeCalendar struct {
	id      string
	summary string
	deleted bool
	events  map[string]*fakeEvent
	order   []string
}

type fakeEvent struct {
	data      map[string]any
	cancelled bool
}

type fakeFailure struct {
	op     string
	status int
	reason string
	// done is an answer lost after Google already did the work.
	done bool
}

// FakeEvent is an event as the person sees it in Google.
type FakeEvent struct {
	// Calendar is the id of the calendar that holds it.
	Calendar    string
	ID          string
	Summary     string
	Description string
	Start       string
	End         string
	TimeZone    string
	Visibility  string
	// Reminders are the minutes of each popup reminder.
	Reminders []int
	// UseDefault would apply the calendar's own reminders.
	UseDefault bool
	Attendees  int
	Color      string
	Recurrence int
}

func NewFake(publicURL, callbackURL *url.URL) *Fake {
	f := &Fake{publicURL: publicURL, callbackURL: callbackURL, accounts: map[string]*fakeAccount{}}
	for _, name := range FakeAccounts {
		f.accounts[name] = &fakeAccount{refreshTokens: map[string]bool{}}
	}
	return f
}

// Client talks to this fake, through memory.
func (f *Fake) Client() *Client {
	return &Client{
		clientID:     fakeClientID,
		clientSecret: fakeSecret,
		callbackURL:  f.callbackURL.String(),
		endpoints:    Endpoints{Authorize: f.publicURL.JoinPath(fakePath).String(), Token: fakeHost + "/token", API: fakeHost + "/calendar/v3"},
		http:         &http.Client{Transport: fakeTransport{f}},
	}
}

type fakeTransport struct{ fake *Fake }

func (t fakeTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	if err := t.fake.wait(request); err != nil {
		return nil, err
	}
	if err := request.Context().Err(); err != nil {
		return nil, err
	}
	recorder := httptest.NewRecorder()
	t.fake.serve(recorder, request)
	return recorder.Result(), nil
}

// FailNext makes the next calls of an operation answer with this status, like Google would.
// op is "token", "create the calendar", "read the calendar", "create the event", "read the event",
// "change the event", "delete the event", "list the invites", "read the invite" or "" for any.
func (f *Fake) FailNext(op string, status int, reason string, times int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for range times {
		f.failures = append(f.failures, fakeFailure{op, status, reason, false})
	}
}

// LoseNextAnswer makes Google do the next call of an operation, then answer with this status, as if the answer was lost.
func (f *Fake) LoseNextAnswer(op string, status int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.failures = append(f.failures, fakeFailure{op, status, "backendError", true})
}

// Heal is Google coming back: the failures still queued are dropped.
func (f *Fake) Heal() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.failures = nil
}

// Hold stops the next call of an operation before Google gets it. arrived closes when the call is waiting;
// it goes on after release, or fails like a call with no answer when its time is up.
func (f *Fake) Hold(op string) (arrived <-chan struct{}, release func()) {
	hold := &fakeHold{op: op, arrived: make(chan struct{}), released: make(chan struct{})}
	f.mu.Lock()
	f.holds = append(f.holds, hold)
	f.mu.Unlock()
	var once sync.Once
	return hold.arrived, func() { once.Do(func() { close(hold.released) }) }
}

func (f *Fake) wait(request *http.Request) error {
	op := operationOf(request)
	f.mu.Lock()
	var hold *fakeHold
	for i, candidate := range f.holds {
		if candidate.op == op {
			hold = candidate
			f.holds = slices.Delete(f.holds, i, i+1)
			break
		}
	}
	f.mu.Unlock()
	if hold == nil {
		return nil
	}
	close(hold.arrived)
	select {
	case <-hold.released:
		return nil
	case <-request.Context().Done():
		return request.Context().Err()
	}
}

// Calls counts the calls to the Calendar API, token refreshes left out.
func (f *Fake) Calls() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.calls
}

// Loud counts the writes to events that did not ask Google to keep quiet, which would email any guest.
func (f *Fake) Loud() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.loud
}

// Reads lists the ids of the events that were read, in order.
func (f *Fake) Reads() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.reads)
}

// Calendars lists the calendars of an account that were not deleted, by name.
func (f *Fake) Calendars(account string) []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var names []string
	for _, calendar := range f.accounts[account].calendars {
		if !calendar.deleted {
			names = append(names, calendar.summary)
		}
	}
	return names
}

// CalendarIDs lists the ids of the calendars of an account that were not deleted, oldest first.
func (f *Fake) CalendarIDs(account string) []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var ids []string
	for _, calendar := range f.accounts[account].calendars {
		if !calendar.deleted {
			ids = append(ids, calendar.id)
		}
	}
	return ids
}

// Events lists the events of an account that were not deleted, in every calendar, in the order they were created.
func (f *Fake) Events(account string) []FakeEvent {
	f.mu.Lock()
	defer f.mu.Unlock()
	var events []FakeEvent
	for _, calendar := range f.accounts[account].calendars {
		if calendar.deleted {
			continue
		}
		for _, id := range calendar.order {
			if event := calendar.events[id]; !event.cancelled {
				events = append(events, readEvent(calendar.id, id, event.data))
			}
		}
	}
	return events
}

// DeleteEventAsPerson deletes an event the way the person does in Google, leaving it as cancelled.
func (f *Fake) DeleteEventAsPerson(account, eventID string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, calendar := range f.accounts[account].calendars {
		if event := calendar.events[eventID]; event != nil {
			event.cancelled = true
		}
	}
}

// ForgetEvent is a deleted event that Google no longer shows at all.
func (f *Fake) ForgetEvent(account, eventID string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, calendar := range f.accounts[account].calendars {
		delete(calendar.events, eventID)
		calendar.order = slices.DeleteFunc(calendar.order, func(id string) bool { return id == eventID })
	}
}

// AddEventAsPerson puts an event of the person in the calendar with this name, which is made if they have none.
func (f *Fake) AddEventAsPerson(account, summary, eventID string, data map[string]any) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var target *fakeCalendar
	for _, calendar := range f.accounts[account].calendars {
		if calendar.summary == summary && !calendar.deleted {
			target = calendar
		}
	}
	if target == nil {
		id := summary + "@pessoal.test"
		if summary == primary {
			id = primary
		}
		target = &fakeCalendar{id: id, summary: summary, events: map[string]*fakeEvent{}}
		f.accounts[account].calendars = append(f.accounts[account].calendars, target)
	}
	target.events[eventID] = &fakeEvent{data: data}
	target.order = append(target.order, eventID)
}

// AddInvite puts an event in the person's own calendar. guest is how they answered, or "" when nobody invited them.
func (f *Fake) AddInvite(account, eventID, summary string, start, end time.Time, zone, guest string) {
	data := map[string]any{
		"id": eventID, "summary": summary, "description": "segredo do convite", "eventType": "default",
		"start":     map[string]any{"dateTime": start.Format(time.RFC3339), "timeZone": zone},
		"end":       map[string]any{"dateTime": end.Format(time.RFC3339), "timeZone": zone},
		"organizer": map[string]any{"email": "recrutador@empresa.test", "self": guest == ""},
	}
	if guest != "" {
		data["attendees"] = []any{map[string]any{"email": account + "@exemplo.test", "self": true, "responseStatus": guest}}
	}
	f.AddEventAsPerson(account, primary, eventID, data)
}

// RevokeInvites is the person taking back only the permission to read their own calendar.
func (f *Fake) RevokeInvites(account string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.accounts[account].noInvites = true
}

// EditEventAsPerson changes fields of an event the way the person does in Google.
func (f *Fake) EditEventAsPerson(account, eventID string, fields map[string]any) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, calendar := range f.accounts[account].calendars {
		if event := calendar.events[eventID]; event != nil {
			for name, value := range fields {
				if value == nil {
					delete(event.data, name)
				} else {
					event.data[name] = value
				}
			}
		}
	}
}

// DeleteCalendarAsPerson deletes a whole calendar with its events.
func (f *Fake) DeleteCalendarAsPerson(account, summary string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, calendar := range f.accounts[account].calendars {
		if calendar.summary == summary {
			calendar.deleted = true
		}
	}
}

// Revoke is the person removing the app's access in their Google account.
func (f *Fake) Revoke(account string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.accounts[account].refreshTokens = map[string]bool{}
}

func (f *Fake) serve(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.URL.Path == "/token" {
		f.serveToken(w, r)
		return
	}
	f.calls++
	name, invites := strings.CutSuffix(strings.TrimPrefix(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "), fakeAccess), withInvites)
	account := f.accounts[name]
	if account == nil || !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer "+fakeAccess) {
		writeGoogleError(w, http.StatusUnauthorized, "authError")
		return
	}
	parts := calendarPath(r)
	op := operationOf(r)
	if len(parts) >= 3 && r.Method != http.MethodGet && r.URL.Query().Get("sendUpdates") != "none" {
		f.loud++
	}
	// The permission of the invites only reads, and the other one does not reach the person's own calendars.
	if len(parts) > 1 && !strings.HasPrefix(parts[1], "agenda") && (!invites || account.noInvites || r.Method != http.MethodGet) {
		writeGoogleError(w, http.StatusForbidden, "insufficientPermissions")
		return
	}
	// The API must never ask for more of the person's own calendar than it uses.
	if query := r.URL.Query(); len(parts) > 2 && parts[1] == primary && (!strings.Contains(query.Get("fields"), inviteFields) || query.Get("maxAttendees") != "1") {
		writeGoogleError(w, http.StatusBadRequest, "invalid")
		return
	}
	if op == "read the event" || op == "read the invite" {
		f.reads = append(f.reads, parts[3])
	}
	if failure, ok := f.takeFailure(op); ok {
		if failure.done {
			f.route(httptest.NewRecorder(), r, account, parts)
		}
		writeGoogleError(w, failure.status, failure.reason)
		return
	}
	f.route(w, r, account, parts)
}

func (f *Fake) route(w http.ResponseWriter, r *http.Request, account *fakeAccount, parts []string) {
	if len(parts) == 1 && r.Method == http.MethodPost {
		var body struct {
			Summary string `json:"summary"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		f.issued++
		// Google never gives an id twice, not even after this fake restarts and forgets its calendars.
		calendar := &fakeCalendar{id: fmt.Sprintf("agenda%d-%s@group.calendar.google.com", f.issued, strings.ToLower(rand.Text()[:8])), summary: body.Summary, events: map[string]*fakeEvent{}}
		account.calendars = append(account.calendars, calendar)
		writeJSON(w, http.StatusOK, map[string]any{"id": calendar.id, "summary": calendar.summary})
		return
	}
	calendar := account.calendar(parts[1])
	if calendar == nil {
		writeGoogleError(w, http.StatusNotFound, "notFound")
		return
	}
	switch {
	case len(parts) == 2 && r.Method == http.MethodGet:
		writeJSON(w, http.StatusOK, map[string]any{"id": calendar.id, "summary": calendar.summary})
	case len(parts) == 3 && r.Method == http.MethodGet:
		list(w, r, calendar)
	case len(parts) == 3 && r.Method == http.MethodPost:
		f.insert(w, r, calendar)
	case len(parts) == 4:
		f.serveEvent(w, r, calendar, parts[3])
	default:
		writeGoogleError(w, http.StatusNotFound, "notFound")
	}
}

// calendarPath splits an API address: "" | "", calendar | "", calendar, "events" | "", calendar, "events", event.
func calendarPath(r *http.Request) []string {
	return strings.Split(strings.TrimPrefix(r.URL.Path, "/calendar/v3/calendars"), "/")
}

func operationOf(r *http.Request) string {
	if r.URL.Path == "/token" {
		return "token"
	}
	parts := calendarPath(r)
	if r.Method == http.MethodGet && len(parts) > 2 && parts[1] == primary {
		if len(parts) == 3 {
			return "list the invites"
		}
		return "read the invite"
	}
	return operation(r.Method, len(parts))
}

// list gives the events that overlap the period, the first to start first, a few at a time.
func list(w http.ResponseWriter, r *http.Request, calendar *fakeCalendar) {
	query := r.URL.Query()
	from, fromErr := time.Parse(time.RFC3339, query.Get("timeMin"))
	until, untilErr := time.Parse(time.RFC3339, query.Get("timeMax"))
	skip, _ := strconv.Atoi(query.Get("pageToken"))
	if fromErr != nil || untilErr != nil || query.Get("singleEvents") != "true" || query.Get("orderBy") != "startTime" {
		writeGoogleError(w, http.StatusBadRequest, "invalid")
		return
	}
	edge := func(event *fakeEvent, name string) time.Time {
		fields, _ := event.data[name].(map[string]any)
		text, _ := fields["dateTime"].(string)
		at, err := time.Parse(time.RFC3339, text)
		if err != nil {
			day, _ := fields["date"].(string)
			at, _ = time.Parse(time.DateOnly, day)
		}
		return at
	}
	var events []*fakeEvent
	for _, event := range calendar.events {
		if !event.cancelled && edge(event, "end").After(from) && edge(event, "start").Before(until) {
			events = append(events, event)
		}
	}
	slices.SortFunc(events, func(a, b *fakeEvent) int {
		if order := edge(a, "start").Compare(edge(b, "start")); order != 0 {
			return order
		}
		return strings.Compare(fmt.Sprint(a.data["id"]), fmt.Sprint(b.data["id"]))
	})
	answer := map[string]any{"timeZone": "America/Sao_Paulo"}
	page := events[min(skip, len(events)):min(skip+fakePage, len(events))]
	items := []any{}
	for _, event := range page {
		items = append(items, withStatus(event.data, "confirmed"))
	}
	answer["items"] = items
	if skip+fakePage < len(events) {
		answer["nextPageToken"] = strconv.Itoa(skip + fakePage)
	}
	writeJSON(w, http.StatusOK, answer)
}

func operation(method string, parts int) string {
	switch {
	case parts == 1:
		return "create the calendar"
	case parts == 2:
		return "read the calendar"
	case parts == 3:
		return "create the event"
	case method == http.MethodGet:
		return "read the event"
	case method == http.MethodPut:
		return "change the event"
	default:
		return "delete the event"
	}
}

func (f *Fake) takeFailure(op string) (fakeFailure, bool) {
	for i, failure := range f.failures {
		if failure.op == op || failure.op == "" {
			f.failures = slices.Delete(f.failures, i, i+1)
			return failure, true
		}
	}
	return fakeFailure{}, false
}

func (a *fakeAccount) calendar(id string) *fakeCalendar {
	for _, calendar := range a.calendars {
		if calendar.id == id && !calendar.deleted {
			return calendar
		}
	}
	return nil
}

func (f *Fake) insert(w http.ResponseWriter, r *http.Request, calendar *fakeCalendar) {
	var data map[string]any
	if json.NewDecoder(r.Body).Decode(&data) != nil || !validEvent(data) {
		writeGoogleError(w, http.StatusBadRequest, "invalid")
		return
	}
	id, _ := data["id"].(string)
	if len(id) < 5 || len(id) > 1024 || !eventIDPattern.MatchString(id) {
		writeGoogleError(w, http.StatusBadRequest, "invalid")
		return
	}
	// A deleted event keeps its id: Google refuses to create another with it.
	if calendar.events[id] != nil {
		writeGoogleError(w, http.StatusConflict, "duplicate")
		return
	}
	calendar.events[id] = &fakeEvent{data: data}
	calendar.order = append(calendar.order, id)
	writeJSON(w, http.StatusOK, withStatus(data, "confirmed"))
}

func (f *Fake) serveEvent(w http.ResponseWriter, r *http.Request, calendar *fakeCalendar, id string) {
	event := calendar.events[id]
	if event == nil {
		writeGoogleError(w, http.StatusNotFound, "notFound")
		return
	}
	switch r.Method {
	case http.MethodGet:
		if event.cancelled {
			writeJSON(w, http.StatusOK, map[string]any{"id": id, "status": "cancelled"})
			return
		}
		writeJSON(w, http.StatusOK, withStatus(event.data, "confirmed"))
	case http.MethodPut:
		var data map[string]any
		if json.NewDecoder(r.Body).Decode(&data) != nil || !validEvent(data) {
			writeGoogleError(w, http.StatusBadRequest, "invalid")
			return
		}
		data["id"] = id
		event.data = data
		// The worst case of a recently deleted event: the change is accepted and the event stays deleted.
		// The sync must read the status before changing, and never count on this.
		if event.cancelled {
			writeJSON(w, http.StatusOK, withStatus(data, "cancelled"))
			return
		}
		writeJSON(w, http.StatusOK, withStatus(data, "confirmed"))
	case http.MethodDelete:
		if event.cancelled {
			writeGoogleError(w, http.StatusGone, "deleted")
			return
		}
		event.cancelled = true
		w.WriteHeader(http.StatusNoContent)
	default:
		writeGoogleError(w, http.StatusNotFound, "notFound")
	}
}

// validEvent refuses what Google refuses: a start and end in both forms, or an all-day event with a time.
func validEvent(data map[string]any) bool {
	for _, edge := range []string{"start", "end"} {
		value, _ := data[edge].(map[string]any)
		_, hasTime := value["dateTime"]
		_, hasDate := value["date"]
		if hasTime == hasDate {
			return false
		}
	}
	return true
}

func withStatus(data map[string]any, status string) map[string]any {
	copied := map[string]any{"status": status}
	for name, value := range data {
		copied[name] = value
	}
	return copied
}

func (f *Fake) serveToken(w http.ResponseWriter, r *http.Request) {
	if r.ParseForm() != nil || r.PostForm.Get("client_id") != fakeClientID || r.PostForm.Get("client_secret") != fakeSecret {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid_client"})
		return
	}
	if failure, ok := f.takeFailure("token"); ok {
		writeJSON(w, failure.status, map[string]string{"error": failure.reason})
		return
	}
	switch r.PostForm.Get("grant_type") {
	case "authorization_code":
		rest, ok := strings.CutPrefix(r.PostForm.Get("code"), fakeCode)
		name, withoutCalendar := strings.CutSuffix(rest, noCalendar)
		name, invites := strings.CutSuffix(name, withInvites)
		account := f.accounts[name]
		if !ok || account == nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_grant"})
			return
		}
		f.issued++
		refresh := fmt.Sprintf("%s%s:%d", fakeRefresh, name, f.issued)
		if invites {
			refresh += withInvites
			account.noInvites = false
		}
		account.refreshTokens[refresh] = true
		scope := "openid"
		if !withoutCalendar {
			scope = Scope
		}
		if invites {
			scope += " " + InvitesScope
		}
		writeJSON(w, http.StatusOK, map[string]any{"access_token": fakeAccess + name, "refresh_token": refresh, "scope": scope, "expires_in": 3599})
	case "refresh_token":
		token := r.PostForm.Get("refresh_token")
		name, _, _ := strings.Cut(strings.TrimPrefix(token, fakeRefresh), ":")
		account := f.accounts[name]
		if account == nil || !account.refreshTokens[token] {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_grant"})
			return
		}
		access := fakeAccess + name
		if strings.HasSuffix(token, withInvites) {
			access += withInvites
		}
		writeJSON(w, http.StatusOK, map[string]any{"access_token": access, "scope": Scope, "expires_in": 3599})
	default:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "unsupported_grant_type"})
	}
}

func writeGoogleError(w http.ResponseWriter, status int, reason string) {
	writeJSON(w, status, map[string]any{"error": map[string]any{
		"code": status, "message": http.StatusText(status), "errors": []map[string]string{{"reason": reason}},
	}})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func readEvent(calendar, id string, data map[string]any) FakeEvent {
	text := func(value any, path ...string) string {
		for _, name := range path {
			object, _ := value.(map[string]any)
			value = object[name]
		}
		s, _ := value.(string)
		return s
	}
	event := FakeEvent{
		Calendar:    calendar,
		ID:          id,
		Summary:     text(data, "summary"),
		Description: text(data, "description"),
		Start:       text(data, "start", "dateTime") + text(data, "start", "date"),
		End:         text(data, "end", "dateTime") + text(data, "end", "date"),
		TimeZone:    text(data, "start", "timeZone"),
		Visibility:  text(data, "visibility"),
	}
	reminders, _ := data["reminders"].(map[string]any)
	event.UseDefault, _ = reminders["useDefault"].(bool)
	overrides, _ := reminders["overrides"].([]any)
	for _, override := range overrides {
		item, _ := override.(map[string]any)
		if minutes, ok := item["minutes"].(float64); ok && item["method"] == "popup" {
			event.Reminders = append(event.Reminders, int(minutes))
		}
	}
	attendees, _ := data["attendees"].([]any)
	event.Attendees = len(attendees)
	event.Color = text(data, "colorId")
	recurrence, _ := data["recurrence"].([]any)
	event.Recurrence = len(recurrence)
	return event
}

// Pages are the fake's consent screen and a view of each account's calendars, for developers.
func (f *Fake) Pages() map[string]http.Handler {
	return map[string]http.Handler{
		"GET " + fakePath:       http.HandlerFunc(f.consentPage),
		"GET " + fakeAgendaPath: http.HandlerFunc(f.agendaPage),
	}
}

var consentPage = template.Must(template.New("").Parse(`<!doctype html>
<html lang="pt-BR">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Google de mentira</title>
<h1>Google de mentira</h1>
<p>Só existe em desenvolvimento. O FastApply quer criar uma agenda e cuidar dos eventos dela.</p>
<ul>
{{range .}}<li><a href="{{.URL}}">{{.Label}}</a></li>
{{end}}</ul>
<p><a href="/v1/dev/google/agenda">Ver as agendas de mentira</a></p>
</html>
`))

func (f *Fake) consentPage(w http.ResponseWriter, r *http.Request) {
	state := r.URL.Query().Get("state")
	back := func(params url.Values) string {
		params.Set("state", state)
		target := *f.callbackURL
		target.RawQuery = params.Encode()
		return target.String()
	}
	type link struct{ URL, Label string }
	var links []link
	invites := strings.Contains(r.URL.Query().Get("scope"), InvitesScope)
	for _, name := range FakeAccounts {
		if invites {
			links = append(links, link{back(url.Values{"code": {fakeCode + name + withInvites}}), "Permitir como " + name + "@exemplo.test, e ler os convites"})
		}
		links = append(links,
			link{back(url.Values{"code": {fakeCode + name}}), "Permitir como " + name + "@exemplo.test"},
			link{back(url.Values{"code": {fakeCode + name + noCalendar}}), "Entrar como " + name + "@exemplo.test, sem marcar a agenda"})
	}
	links = append(links, link{back(url.Values{"error": {"access_denied"}}), "Cancelar"})
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_ = consentPage.Execute(w, links)
}

var agendaPage = template.Must(template.New("").Parse(`<!doctype html>
<html lang="pt-BR">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Agendas de mentira</title>
<h1>Agendas de mentira</h1>
<p>O que o FastApply enviou. Some quando a API reinicia.</p>
{{range .}}<h2>{{.Account}}@exemplo.test</h2>
<ul>
{{range .Events}}<li>{{.Calendar}}: {{.Summary}}, {{.Start}} ({{.TimeZone}}), aviso {{.Reminders}} min antes</li>
{{else}}<li>Nenhum evento</li>
{{end}}</ul>
{{end}}</html>
`))

func (f *Fake) agendaPage(w http.ResponseWriter, _ *http.Request) {
	type view struct {
		Account string
		Events  []FakeEvent
	}
	var views []view
	for _, name := range FakeAccounts {
		views = append(views, view{name, f.Events(name)})
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_ = agendaPage.Execute(w, views)
}
