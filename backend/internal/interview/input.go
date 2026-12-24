package interview

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"time"

	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

const (
	maxTitle   = 200
	minMinutes = 5
	// maxMinutes is also in the table's check and in the period query.
	maxMinutes = 480
)

// schedule is what remarcar changes, and what criar sets first.
type schedule struct {
	title    string
	startsAt time.Time
	minutes  int32
	timeZone string
}

type newInterview struct {
	applicationID string
	schedule
}

// hash sums up the request, so a retry can be told from another request with the same key.
func (n newInterview) hash() []byte {
	sum := sha256.New()
	for _, part := range []string{n.applicationID, n.title, n.timeZone} {
		_ = binary.Write(sum, binary.BigEndian, int64(len(part)))
		sum.Write([]byte(part))
	}
	_ = binary.Write(sum, binary.BigEndian, n.startsAt.UnixMilli())
	_ = binary.Write(sum, binary.BigEndian, n.minutes)
	return sum.Sum(nil)
}

func readNew(body request.Fields) (input newInterview, wrong []problem.Field) {
	input.applicationID, _ = request.Read[string](body, "candidaturaId")
	if !request.IsUUID(input.applicationID) {
		wrong = append(wrong, problem.Field{Name: "candidaturaId", Message: "Esta candidatura não existe."})
	}
	input.schedule, wrong = readSchedule(body, wrong)
	return input, wrong
}

func readSchedule(body request.Fields, wrong []problem.Field) (s schedule, _ []problem.Field) {
	title, _ := request.Read[string](body, "titulo")
	title, ok := request.Line(title, maxTitle)
	if !ok || title == "" {
		wrong = append(wrong, problem.Field{Name: "titulo", Message: fmt.Sprintf("Escreva um texto de 1 a %d caracteres, em uma linha.", maxTitle)})
	}
	s.title = title

	startsAt, ok := request.Read[int64](body, "inicio")
	s.startsAt = time.UnixMilli(startsAt)
	if !ok || s.startsAt.Before(startsAtLeast) || s.startsAt.After(request.Now().AddDate(2, 0, 0)) {
		wrong = append(wrong, problem.Field{Name: "inicio", Message: "Envie um instante em milissegundos, de 2000 até dois anos a partir de hoje."})
	}

	minutes, ok := request.Read[int32](body, "minutos")
	if !ok || minutes < minMinutes || minutes > maxMinutes {
		wrong = append(wrong, problem.Field{Name: "minutos", Message: fmt.Sprintf("Use um número inteiro de %d a %d.", minMinutes, maxMinutes)})
	}
	s.minutes = minutes

	s.timeZone, _ = request.Read[string](body, "fuso")
	if !request.IsZone(s.timeZone) {
		wrong = append(wrong, problem.Field{Name: "fuso", Message: "Use um fuso IANA, como America/Sao_Paulo."})
	}
	return s, wrong
}
