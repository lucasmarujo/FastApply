// Package problem writes API errors as RFC 9457 problem details.
package problem

import (
	"encoding/json"
	"net/http"
)

type Code string

const (
	NoSession       Code = "sem_sessao"
	NotFound        Code = "nao_encontrado"
	OriginRefused   Code = "origem_recusada"
	TooManyAttempts Code = "muitas_tentativas"
	TooManyRequests Code = "muitos_pedidos"
	Internal        Code = "erro_interno"
	InvalidRequest  Code = "dados_invalidos"
	InvalidFields   Code = "validacao_falhou"
	Conflict        Code = "conflito"
	TooLarge        Code = "pedido_grande"
	// GoogleUnavailable is this copy of the API running without Google, not Google failing.
	GoogleUnavailable Code = "google_indisponivel"
	// GoogleFailed is Google not answering a person who waits for it.
	GoogleFailed     Code = "google_com_falha"
	RobotNotPaired   Code = "robo_nao_pareado"
	CodeRefused      Code = "codigo_recusado"
	AutomationOff    Code = "automacao_desligada"
	NoConsent        Code = "sem_consentimento"
	DailyLimit       Code = "teto_diario"
	AlreadyContacted Code = "contato_repetido"
)

// Field says what is wrong with one field of the request.
type Field struct {
	Name    string `json:"campo"`
	Message string `json:"mensagem"`
}

type body struct {
	Type   string  `json:"type"`
	Title  string  `json:"title"`
	Status int     `json:"status"`
	Detail string  `json:"detail"`
	Code   Code    `json:"codigo"`
	Fields []Field `json:"campos,omitempty"`
}

func Write(w http.ResponseWriter, status int, code Code, detail string, wrong ...Field) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body{"about:blank", http.StatusText(status), status, detail, code, wrong})
}
