package google

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

// InvitesScope reads the events of every calendar of the person, and changes none. It is only asked for when they
// turn the search for invites on.
const InvitesScope = "https://www.googleapis.com/auth/calendar.events.readonly"

// primary is the name Google gives the person's own calendar.
const primary = "primary"

// Google leaves out of its answers everything that is not named here: description, place, guests and links never
// reach the API. maxAttendees=1 keeps only the person among the guests.
const inviteFields = "id,status,summary,eventType,start,end,organizer(self),attendees(self,responseStatus)"

// Invite is the little the API reads of an event in the person's own calendar.
type Invite struct {
	ID        string `json:"id"`
	Status    string `json:"status"`
	Summary   string `json:"summary"`
	EventType string `json:"eventType"`
	Start     Edge   `json:"start"`
	End       Edge   `json:"end"`
	Organizer struct {
		Self bool `json:"self"`
	} `json:"organizer"`
	Attendees []struct {
		Self           bool   `json:"self"`
		ResponseStatus string `json:"responseStatus"`
	} `json:"attendees"`
}

// Edge is when an event starts or ends. An all-day event has no Time.
type Edge struct {
	Time     *time.Time `json:"dateTime"`
	TimeZone string     `json:"timeZone"`
}

// InvitePage is one page of events. Next is empty on the last one.
type InvitePage struct {
	Items    []Invite `json:"items"`
	Next     string   `json:"nextPageToken"`
	TimeZone string   `json:"timeZone"`
}

// Invites reads one page of the person's own calendar, with each occurrence of a repeated event on its own.
func (s *Session) Invites(ctx context.Context, from, until time.Time, page string) (InvitePage, error) {
	query := url.Values{
		"timeMin":      {from.UTC().Format(time.RFC3339)},
		"timeMax":      {until.UTC().Format(time.RFC3339)},
		"singleEvents": {"true"},
		"orderBy":      {"startTime"},
		"maxResults":   {strconv.Itoa(250)},
		"maxAttendees": {"1"},
		"fields":       {"nextPageToken,timeZone,items(" + inviteFields + ")"},
	}
	if page != "" {
		query.Set("pageToken", page)
	}
	var answer InvitePage
	err := s.call(ctx, "list the invites", http.MethodGet, "/calendars/"+primary+"/events", query, nil, &answer)
	return answer, err
}

// Invite reads one event of the person's own calendar, deleted ones included, with Status "cancelled".
func (s *Session) Invite(ctx context.Context, id string) (Invite, error) {
	var answer Invite
	query := url.Values{"maxAttendees": {"1"}, "fields": {inviteFields}}
	err := s.call(ctx, "read the invite", http.MethodGet, eventPath(primary, id), query, nil, &answer)
	return answer, err
}
