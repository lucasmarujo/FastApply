package calendar

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"errors"
)

const sealVersion = 1

var errSealed = errors.New("the credential does not open with this key and account")

// sealer encrypts each credential with the account it belongs to, so a row copied to another account does not open.
type sealer struct {
	aead  cipher.AEAD
	keyID []byte
}

func newSealer(key []byte) (*sealer, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(key)
	return &sealer{aead, sum[:8]}, nil
}

// seal writes the version, then which key sealed it, so a credential sealed with another key is told apart from a broken one.
func (s *sealer) seal(accountID, secret string) []byte {
	header := append([]byte{sealVersion}, s.keyID...)
	return s.aead.Seal(header, nil, []byte(secret), []byte(accountID))
}

// mine reports whether the current key sealed the credential.
func (s *sealer) mine(sealed []byte) bool {
	return len(sealed) > 1+len(s.keyID) && sealed[0] == sealVersion && bytes.Equal(sealed[1:1+len(s.keyID)], s.keyID)
}

func (s *sealer) open(accountID string, sealed []byte) (string, error) {
	if !s.mine(sealed) {
		return "", errSealed
	}
	secret, err := s.aead.Open(nil, nil, sealed[1+len(s.keyID):], []byte(accountID))
	if err != nil {
		return "", errSealed
	}
	return string(secret), nil
}
