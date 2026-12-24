package request

import (
	"regexp"
	"time"

	// The zone names must not depend on the files of the machine the API runs on.
	_ "time/tzdata"
)

// zonePattern takes the IANA names as written: every part starts with a capital, as in America/Sao_Paulo or UTC.
var zonePattern = regexp.MustCompile(`^[A-Z][A-Za-z0-9_+-]*(/[A-Z][A-Za-z0-9_+-]*)*$`)

// IsZone refuses Local, which is the server's zone, and the empty name, which is UTC.
func IsZone(name string) bool {
	if name == "Local" || !zonePattern.MatchString(name) {
		return false
	}
	_, err := time.LoadLocation(name)
	return err == nil
}
