package keyring_test

import (
	"bytes"
	"encoding/base64"
	"testing"

	"github.com/lucasmarujo/FastApply/backend/internal/keyring"
)

func pair(id string, fill byte) string {
	return id + ":" + base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{fill}, 32))
}

func parse(t *testing.T, raw string) *keyring.Keyring {
	t.Helper()
	ring, err := keyring.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	return ring
}

func TestOnlyTheSameOwnerOpensTheText(t *testing.T) {
	ring := parse(t, pair("k1", 1))
	const text = `\section{Experiência}`
	id, sealed := ring.Seal("maria", text)
	if id != "k1" || bytes.Contains(sealed, []byte("section")) {
		t.Fatalf("sealed with %q, readable: %t", id, bytes.Contains(sealed, []byte("section")))
	}
	if opened, err := ring.Open("maria", id, sealed); err != nil || opened != text {
		t.Errorf("Open = %q, %v", opened, err)
	}
	if _, err := ring.Open("joao", id, sealed); err != keyring.ErrSealed {
		t.Errorf("another owner got %v", err)
	}
	sealed[len(sealed)-1] ^= 1
	if _, err := ring.Open("maria", id, sealed); err != keyring.ErrSealed {
		t.Errorf("a damaged text got %v", err)
	}
	if _, err := ring.Open("maria", id, nil); err != keyring.ErrSealed {
		t.Errorf("a missing text got %v", err)
	}
}

func TestReplacingTheKeyKeepsReadingWithThePreviousOne(t *testing.T) {
	oldID, sealed := parse(t, pair("k1", 1)).Seal("maria", "texto")

	during := parse(t, pair("k2", 2)+","+pair("k1", 1))
	if opened, err := during.Open("maria", oldID, sealed); err != nil || opened != "texto" {
		t.Errorf("with the previous key: %q, %v", opened, err)
	}
	if id, _ := during.Seal("maria", "texto"); id != "k2" {
		t.Errorf("sealed with %q, want the current key", id)
	}

	if _, err := parse(t, pair("k2", 2)).Open("maria", oldID, sealed); err != keyring.ErrSealed {
		t.Errorf("without the previous key: %v", err)
	}
}

func TestInvalidKeyringsAreRefused(t *testing.T) {
	for name, raw := range map[string]string{
		"empty":           "",
		"no id":           pair("", 1),
		"no key":          "k1",
		"id with a space": pair("k 1", 1),
		"not base64":      "k1:não é base64!",
		"16 bytes":        "k1:" + base64.StdEncoding.EncodeToString(make([]byte, 16)),
		"repeated id":     pair("k1", 1) + "," + pair("k1", 2),
		"three keys":      pair("k1", 1) + "," + pair("k2", 2) + "," + pair("k3", 3),
		"trailing comma":  pair("k1", 1) + ",",
	} {
		if _, err := keyring.Parse(raw); err != keyring.ErrInvalid {
			t.Errorf("%s: %v", name, err)
		}
	}
}
