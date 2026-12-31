package auth

import (
	"crypto/rand"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lucasmarujo/FastApply/backend/internal/database/queries"
	"github.com/lucasmarujo/FastApply/backend/internal/problem"
	"github.com/lucasmarujo/FastApply/backend/internal/request"
)

const (
	robotsPath       = "/v1/robot-devices"
	credentialPrefix = "fa_robo_"
	pairingCodeSize  = 8
	maxRobots        = 10
	maxRobotName     = 60
	maxRobotVersion  = 40
)

var (
	// pairingCodePattern has no 0, 1, 8 or 9, which are easy to mistake for letters.
	pairingCodePattern  = regexp.MustCompile(`^[A-Z2-7]{8}$`)
	pairingCodeCleaner  = strings.NewReplacer(" ", "", "-", "")
	errPairingCode      = request.Refusal{Status: http.StatusUnprocessableEntity, Code: problem.CodeRefused, Detail: "Este código está errado, venceu ou já foi usado. Gere outro no portal."}
	errTooManyRobots    = request.Refusal{Status: http.StatusConflict, Code: problem.Conflict, Detail: fmt.Sprintf("A conta já tem %d robôs. Desconecte um para conectar outro.", maxRobots)}
	errRobotNotFound    = request.Refusal{Status: http.StatusNotFound, Code: problem.NotFound, Detail: "Este robô não existe."}
	errRobotNotAccepted = request.Refusal{Status: http.StatusUnauthorized, Code: problem.RobotNotPaired, Detail: "Este robô não está conectado a uma conta. Gere um código no portal e conecte de novo."}
)

type pairingCodeResponse struct {
	Code      string    `json:"codigo"`
	ExpiresAt time.Time `json:"expira_em"`
}

type robotResponse struct {
	ID             string     `json:"id"`
	Name           string     `json:"nome"`
	Version        string     `json:"versao"`
	GmailConnected bool       `json:"gmail_conectado"`
	Online         bool       `json:"online"`
	PairedAt       time.Time  `json:"pareado_em"`
	LastSeenAt     *time.Time `json:"visto_em"`
}

type credentialResponse struct {
	ID         string `json:"id"`
	Credential string `json:"credencial"`
}

// ProtectRobot guards a route of the robot: it needs the credential of a robot that was not revoked.
func (a *Auth) ProtectRobot(next func(w http.ResponseWriter, r *http.Request, accountID, robotID string)) http.Handler {
	return noStore(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		credential, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || !strings.HasPrefix(credential, credentialPrefix) {
			a.refuseRobot(w, r)
			return
		}
		if !a.mayLookUpSession(w, r) {
			return
		}
		robot, err := a.queries.FindRobot(r.Context(), hashToken(credential))
		if errors.Is(err, pgx.ErrNoRows) {
			a.countUnknownSession(r)
			a.refuseRobot(w, r)
			return
		}
		if err != nil {
			a.fail(w, r, err)
			return
		}
		if a.limitRequests(w, r, "robo:"+robot.ID) {
			next(w, r, robot.AccountID, robot.ID)
		}
	}))
}

func (a *Auth) refuseRobot(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("WWW-Authenticate", "Bearer")
	request.Fail(w, r, a.log, errRobotNotAccepted)
}

func (a *Auth) createPairingCode(w http.ResponseWriter, r *http.Request, accountID string) {
	paired, err := a.queries.CountRobots(r.Context(), accountID)
	if err == nil && paired >= maxRobots {
		err = errTooManyRobots
	}
	if err != nil {
		request.Fail(w, r, a.log, err)
		return
	}
	code := rand.Text()[:pairingCodeSize]
	expiresAt, err := a.queries.SavePairingCode(r.Context(), queries.SavePairingCodeParams{AccountID: accountID, CodeHash: hashToken(code)})
	if err != nil {
		a.fail(w, r, err)
		return
	}
	request.WriteJSON(w, http.StatusCreated, pairingCodeResponse{Code: code, ExpiresAt: expiresAt.UTC()})
}

// pairRobot trades a code for the robot's credential, which is only shown here.
func (a *Auth) pairRobot(w http.ResponseWriter, r *http.Request) {
	body, ok := request.Body(w, r)
	if !ok {
		return
	}
	var wrong []problem.Field
	code, _ := request.Read[string](body, "codigo")
	code = strings.ToUpper(pairingCodeCleaner.Replace(code))
	if !pairingCodePattern.MatchString(code) {
		wrong = append(wrong, problem.Field{Name: "codigo", Message: "Envie o código de 8 letras e números que aparece no portal."})
	}
	name, _ := request.Read[string](body, "nome")
	name, fits := request.Line(name, maxRobotName)
	if !fits || name == "" {
		wrong = append(wrong, problem.Field{Name: "nome", Message: fmt.Sprintf("Escreva um texto de 1 a %d caracteres, em uma linha.", maxRobotName)})
	}
	if len(wrong) > 0 {
		request.RefuseFields(w, wrong)
		return
	}

	paired := credentialResponse{Credential: credentialPrefix + newToken()}
	err := pgx.BeginFunc(r.Context(), a.pool, func(tx pgx.Tx) error {
		q := a.queries.WithTx(tx)
		accountID, err := q.UsePairingCode(r.Context(), hashToken(code))
		if errors.Is(err, pgx.ErrNoRows) {
			return errPairingCode
		}
		if err != nil {
			return err
		}
		paired.ID, err = q.PairRobot(r.Context(), queries.PairRobotParams{
			AccountID: accountID, Name: name, CredentialHash: hashToken(paired.Credential),
		})
		if err != nil {
			return err
		}
		return q.RecordAudit(r.Context(), auditRobotPaired)
	})
	if err != nil {
		// A right code never clears the count, or a person could guess codes forever with an account of their own.
		if errors.Is(err, errPairingCode) && a.pairings.fail(a.origin(r)) {
			a.recordBlock(r.Context())
		}
		request.Fail(w, r, a.log, err)
		return
	}
	request.WriteJSON(w, http.StatusCreated, paired)
}

func (a *Auth) listRobots(w http.ResponseWriter, r *http.Request, accountID string) {
	robots, err := a.queries.ListRobots(r.Context(), accountID)
	if err != nil {
		a.fail(w, r, err)
		return
	}
	list := make([]robotResponse, 0, len(robots))
	for _, robot := range robots {
		item := robotResponse{
			ID:             robot.ID,
			Name:           robot.Name,
			Version:        robot.Version,
			GmailConnected: robot.GmailConnected,
			Online:         robot.Online,
			PairedAt:       robot.PairedAt.UTC(),
		}
		if robot.LastSeenAt != nil {
			seen := robot.LastSeenAt.UTC()
			item.LastSeenAt = &seen
		}
		list = append(list, item)
	}
	writeJSON(w, list)
}

// revokeRobot gives the same answer for an unknown, malformed or someone else's id.
func (a *Auth) revokeRobot(w http.ResponseWriter, r *http.Request, accountID string) {
	id := r.PathValue("id")
	var revoked int64
	if uuidPattern.MatchString(id) {
		err := pgx.BeginFunc(r.Context(), a.pool, func(tx pgx.Tx) error {
			q := a.queries.WithTx(tx)
			var err error
			revoked, err = q.RevokeRobot(r.Context(), queries.RevokeRobotParams{ID: id, AccountID: accountID})
			if err != nil || revoked == 0 {
				return err
			}
			return q.RecordAudit(r.Context(), auditRobotRevoked)
		})
		if err != nil {
			a.fail(w, r, err)
			return
		}
	}
	if revoked == 0 {
		request.Fail(w, r, a.log, errRobotNotFound)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *Auth) recordPulse(w http.ResponseWriter, r *http.Request, _, robotID string) {
	body, ok := request.Body(w, r)
	if !ok {
		return
	}
	var wrong []problem.Field
	version, sent := request.Read[string](body, "versao")
	version, fits := request.Line(version, maxRobotVersion)
	if !sent || !fits {
		wrong = append(wrong, problem.Field{Name: "versao", Message: fmt.Sprintf("Escreva um texto de até %d caracteres, em uma linha.", maxRobotVersion)})
	}
	gmail, sent := request.Read[bool](body, "gmail_conectado")
	if !sent {
		wrong = append(wrong, problem.Field{Name: "gmail_conectado", Message: "Use true se o Gmail está conectado neste computador, ou false."})
	}
	if len(wrong) > 0 {
		request.RefuseFields(w, wrong)
		return
	}
	if err := a.queries.RecordPulse(r.Context(), queries.RecordPulseParams{ID: robotID, Version: version, GmailConnected: gmail}); err != nil {
		a.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
