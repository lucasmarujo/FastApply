package config

import (
	"strings"
	"testing"
)

func TestTheAPIOnlyStartsWithValidDataKeys(t *testing.T) {
	for name, value := range map[string]string{
		"one key":  "k1:" + testKey,
		"rotation": "k2:" + testKey + ",k1:" + testKey,
	} {
		if cfg, err := Carregar(ambiente(productionWith(map[string]string{VarDataKeys: value}))); err != nil || cfg.DataKeys == nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	// Development needs it too: there is no default key that could reach production.
	for name, values := range map[string]map[string]string{
		"absent in production":  productionWith(map[string]string{VarDataKeys: ""}),
		"absent in development": developmentWith(map[string]string{VarDataKeys: ""}),
		"without an id":         productionWith(map[string]string{VarDataKeys: testKey}),
	} {
		_, err := Carregar(ambiente(values))
		if err == nil || !strings.Contains(err.Error(), VarDataKeys) {
			t.Errorf("%s: expected an error about %s, got %v", name, VarDataKeys, err)
		} else if strings.Contains(err.Error(), testKey) {
			t.Errorf("%s: the error shows the key", name)
		}
	}
}
