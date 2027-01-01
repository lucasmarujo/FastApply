// Package keyring encrypts the sensitive fields of the database, with keys that can be replaced.
package keyring

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"errors"
	"regexp"
	"strings"
)

const (
	keySize = 32 // AES-256
	// maxKeys are the current key and the one before it.
	maxKeys = 2
)

var (
	// ErrInvalid never says what is wrong with which key, so that no part of a key reaches the log.
	ErrInvalid = errors.New("invalid keyring")
	// ErrSealed is a text sealed with a key that is not here, for another owner, or damaged.
	ErrSealed = errors.New("the text does not open with these keys and this owner")

	idPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,32}$`)
)

// Keyring seals with the current key and opens with any of its keys.
type Keyring struct {
	current string
	keys    map[string]cipher.AEAD
}

// Parse reads "id:base64", or "current:base64,previous:base64" while a key is being replaced.
func Parse(raw string) (*Keyring, error) {
	pairs := strings.Split(raw, ",")
	if len(pairs) > maxKeys {
		return nil, ErrInvalid
	}
	ring := &Keyring{keys: map[string]cipher.AEAD{}}
	for i, pair := range pairs {
		id, encoded, _ := strings.Cut(strings.TrimSpace(pair), ":")
		key, err := base64.StdEncoding.DecodeString(encoded)
		if err != nil || len(key) != keySize || !idPattern.MatchString(id) || ring.keys[id] != nil {
			return nil, ErrInvalid
		}
		block, err := aes.NewCipher(key)
		if err != nil {
			return nil, ErrInvalid
		}
		if ring.keys[id], err = cipher.NewGCMWithRandomNonce(block); err != nil {
			return nil, ErrInvalid
		}
		if i == 0 {
			ring.current = id
		}
	}
	return ring, nil
}

// Seal also returns the id of the key, to be stored next to the sealed text. Only the same owner opens it, so a row
// copied to another account, or a text moved to another field, does not open.
func (k *Keyring) Seal(owner, text string) (keyID string, sealed []byte) {
	return k.current, k.keys[k.current].Seal(nil, nil, []byte(text), []byte(owner))
}

func (k *Keyring) Open(owner, keyID string, sealed []byte) (string, error) {
	key := k.keys[keyID]
	if key == nil {
		return "", ErrSealed
	}
	text, err := key.Open(nil, nil, sealed, []byte(owner))
	if err != nil {
		return "", ErrSealed
	}
	return string(text), nil
}
