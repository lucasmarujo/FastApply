package calendar

import (
	"html"
	"strconv"
	"strings"
	"time"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
)

// reminderChoices are the reminders the person can pick, longest first.
var reminderChoices = []int{60, 30, 10}

// reminderMargin keeps a reminder from being set for a moment that passes before Google saves it.
const reminderMargin = time.Minute

// reminderFor is the longest choice up to the preference whose alert is still ahead. A reminder in the past
// would never ring, so an interview too close for any gets one at its start, and one that started gets none.
func reminderFor(preference int, start, now time.Time) (minutes int, ok bool) {
	if !start.After(now) {
		return 0, false
	}
	for _, choice := range reminderChoices {
		if choice <= preference && !start.Add(-time.Duration(choice)*time.Minute).Before(now.Add(reminderMargin)) {
			return choice, true
		}
	}
	return 0, true
}

// eventID uses only the characters Google accepts. A new generation is a new event.
func eventID(interviewID string, generation int32) string {
	id := strings.ToLower(strings.ReplaceAll(interviewID, "-", ""))
	if generation > 0 {
		id += "g" + strconv.Itoa(int(generation))
	}
	return id
}

// eventFields are what the FastApply decides in an event. Anything else the person set in Google stays.
func eventFields(item queries.GoogleWorkRow, preference int, now time.Time) map[string]any {
	zone, err := time.LoadLocation(item.TimeZone)
	if err != nil {
		zone = time.UTC // the interview package only stores known zones
	}
	start := item.StartsAt.In(zone)
	end := start.Add(time.Duration(item.Minutes) * time.Minute)
	overrides := []map[string]any{}
	if minutes, ok := reminderFor(preference, item.StartsAt, now); ok {
		overrides = append(overrides, map[string]any{"method": "popup", "minutes": minutes})
	}
	return map[string]any{
		"summary": item.Title + " · " + item.Company,
		// Google reads the description as HTML.
		"description": "Cargo: " + html.EscapeString(item.Role) + "\n\nCriado pelo FastApply",
		"start":       map[string]any{"dateTime": start.Format(time.RFC3339), "timeZone": item.TimeZone},
		"end":         map[string]any{"dateTime": end.Format(time.RFC3339), "timeZone": item.TimeZone},
		"reminders":   map[string]any{"useDefault": false, "overrides": overrides},
		// Someone who can read the person's calendar sees only that they are busy.
		"visibility": "private",
		"status":     "confirmed",
	}
}

// replaced puts the FastApply's fields over the event Google has. Being one event at one time is ours too:
// an all-day event or a repetition the person made is undone.
func replaced(current, fields map[string]any) map[string]any {
	event := map[string]any{}
	for name, value := range current {
		event[name] = value
	}
	for _, name := range []string{"recurrence", "recurringEventId", "originalStartTime"} {
		delete(event, name)
	}
	for name, value := range fields {
		event[name] = value
	}
	return event
}
