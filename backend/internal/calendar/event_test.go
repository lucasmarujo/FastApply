package calendar

import (
	"testing"
	"time"
)

func TestReminderIsTheLongestThatIsStillAhead(t *testing.T) {
	now := time.Date(2027, time.March, 10, 14, 0, 0, 0, time.UTC)
	for name, test := range map[string]struct {
		preference int
		ahead      time.Duration
		want       int
		ok         bool
	}{
		"60 chosen, 50 minutes ahead":         {60, 50 * time.Minute, 30, true},
		"60 chosen, exactly an hour ahead":    {60, time.Hour, 30, true},
		"60 chosen, 62 minutes ahead":         {60, 62 * time.Minute, 60, true},
		"60 chosen, 20 minutes ahead":         {60, 20 * time.Minute, 10, true},
		"60 chosen, 11 minutes ahead":         {60, 11 * time.Minute, 10, true},
		"60 chosen, 8 minutes ahead":          {60, 8 * time.Minute, 0, true},
		"60 chosen, 30 seconds ahead":         {60, 30 * time.Second, 0, true},
		"10 chosen, 3 hours ahead":            {10, 3 * time.Hour, 10, true},
		"30 chosen, 20 minutes ahead":         {30, 20 * time.Minute, 10, true},
		"30 chosen, tomorrow":                 {30, 24 * time.Hour, 30, true},
		"started now":                         {30, 0, 0, false},
		"started ten minutes ago":             {30, -10 * time.Minute, 0, false},
		"10 chosen, 10 minutes and 30 s left": {10, 10*time.Minute + 30*time.Second, 0, true},
	} {
		t.Run(name, func(t *testing.T) {
			minutes, ok := reminderFor(test.preference, now.Add(test.ahead), now)
			if minutes != test.want || ok != test.ok {
				t.Errorf("got %d, %v; want %d, %v", minutes, ok, test.want, test.ok)
			}
		})
	}
}

func TestEventIDsUseOnlyGooglesCharacters(t *testing.T) {
	const interview = "0195F3A2-7C1B-7D4E-9A0B-1C2D3E4F5A6B"
	if got := eventID(interview, 0); got != "0195f3a27c1b7d4e9a0b1c2d3e4f5a6b" {
		t.Errorf("generation 0 is %q", got)
	}
	if got := eventID(interview, 12); got != "0195f3a27c1b7d4e9a0b1c2d3e4f5a6bg12" {
		t.Errorf("generation 12 is %q", got)
	}
}
