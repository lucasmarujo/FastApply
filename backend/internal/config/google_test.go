package config

import (
	"bytes"
	"encoding/base64"
	"strings"
	"testing"
)

var testKey = base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))

// Criteria 31 and 32: none of the variables, or all three.
func TestGoogleNeedsAllItsVariablesOrNone(t *testing.T) {
	cfg, err := Carregar(ambiente(productionWith(nil)))
	if err != nil || cfg.Google.Enabled {
		t.Fatalf("without the Google variables: %+v, %v", cfg.Google, err)
	}
	cfg, err = Carregar(ambiente(productionWith(map[string]string{
		VarGoogleClientID: "id", VarGoogleClientSecret: "segredo", VarGoogleKey: testKey,
	})))
	if err != nil || !cfg.Google.Enabled || cfg.Google.Fake || !bytes.Equal(cfg.Google.Key, bytes.Repeat([]byte{7}, 32)) {
		t.Fatalf("with the three Google variables: enabled %v, fake %v, %v", cfg.Google.Enabled, cfg.Google.Fake, err)
	}

	const secret = "valor-secreto"
	all := map[string]string{VarGoogleClientID: secret, VarGoogleClientSecret: secret, VarGoogleKey: testKey}
	for _, missing := range []string{VarGoogleClientID, VarGoogleClientSecret, VarGoogleKey} {
		values := map[string]string{}
		for name, value := range all {
			if name != missing {
				values[name] = value
			}
		}
		_, err := Carregar(ambiente(productionWith(values)))
		if err == nil || !strings.Contains(err.Error(), missing) {
			t.Errorf("without %s: %v", missing, err)
		} else if strings.Contains(err.Error(), secret) || strings.Contains(err.Error(), testKey) {
			t.Errorf("without %s the error shows a value: %v", missing, err)
		}
	}
}

// Criterion 32.
func TestABadGoogleKeyIsRefusedWithoutBeingShown(t *testing.T) {
	for name, key := range map[string]string{
		"not base64":   "não é base64!",
		"16 bytes":     base64.StdEncoding.EncodeToString(make([]byte, 16)),
		"33 bytes":     base64.StdEncoding.EncodeToString(make([]byte, 33)),
		"url alphabet": base64.URLEncoding.EncodeToString(bytes.Repeat([]byte{0xfb}, 32)),
	} {
		t.Run(name, func(t *testing.T) {
			_, err := Carregar(ambiente(productionWith(map[string]string{
				VarGoogleClientID: "id", VarGoogleClientSecret: "segredo", VarGoogleKey: key,
			})))
			if err == nil || !strings.Contains(err.Error(), VarGoogleKey) {
				t.Fatalf("expected an error about %s, got %v", VarGoogleKey, err)
			}
			if strings.Contains(err.Error(), key) {
				t.Errorf("the error shows the key: %v", err)
			}
		})
	}
}

// Criterion 32: the fake Google only runs on a developer's machine.
func TestFakeGoogleOnlyStartsInLocalDevelopment(t *testing.T) {
	cfg, err := Carregar(ambiente(developmentWith(map[string]string{VarGoogleFake: "true"})))
	if err != nil || !cfg.Google.Enabled || !cfg.Google.Fake || len(cfg.Google.Key) != 32 {
		t.Fatalf("the fake Google in development: %+v, %v", cfg.Google, err)
	}
	for name, values := range map[string]map[string]string{
		"production":     productionWith(map[string]string{VarGoogleFake: "true"}),
		"listens on all": developmentWith(map[string]string{VarGoogleFake: "true", VarDiscordFake: "false", VarEndereco: "0.0.0.0:8080"}),
		"public address": developmentWith(map[string]string{VarGoogleFake: "true", VarDiscordFake: "false", VarPublicURL: "http://fastapply.test", VarPortalURL: "http://fastapply.test"}),
		"not a boolean":  developmentWith(map[string]string{VarGoogleFake: "sim"}),
	} {
		t.Run(name, func(t *testing.T) {
			_, err := Carregar(ambiente(values))
			if err == nil || !strings.Contains(err.Error(), VarGoogleFake) {
				t.Fatalf("expected an error about %s, got %v", VarGoogleFake, err)
			}
		})
	}
}

// The search for invites needs a permission Google may have to approve, so it only comes on when asked.
func TestTheInvitesStayOffUntilTurnedOn(t *testing.T) {
	real := map[string]string{VarGoogleClientID: "id", VarGoogleClientSecret: "segredo", VarGoogleKey: testKey}
	cfg, err := Carregar(ambiente(productionWith(real)))
	if err != nil || cfg.Google.Invites {
		t.Errorf("by default: %v, %v", cfg.Google.Invites, err)
	}
	real[VarGoogleInvites] = "true"
	if cfg, err = Carregar(ambiente(productionWith(real))); err != nil || !cfg.Google.Invites {
		t.Errorf("turned on: %v, %v", cfg.Google.Invites, err)
	}
	real[VarGoogleInvites] = "sim"
	if _, err = Carregar(ambiente(productionWith(real))); err == nil || !strings.Contains(err.Error(), VarGoogleInvites) {
		t.Errorf("not a boolean: %v", err)
	}
}
