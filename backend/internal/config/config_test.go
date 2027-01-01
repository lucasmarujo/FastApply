package config

import (
	"log/slog"
	"maps"
	"strings"
	"testing"
)

func ambiente(valores map[string]string) func(string) (string, bool) {
	return func(nome string) (string, bool) {
		valor, existe := valores[nome]
		return valor, existe
	}
}

func developmentWith(changes map[string]string) map[string]string {
	values := map[string]string{
		VarEndereco:    "127.0.0.1:8080",
		VarEnvironment: "desenvolvimento",
		VarPublicURL:   "http://localhost:8080",
		VarPortalURL:   "http://localhost:5173",
		VarDatabaseURL: "postgres://localhost/fastapply",
		VarDiscordFake: "true",
		VarDataKeys:    "k1:" + testKey,
	}
	maps.Copy(values, changes)
	return values
}

func productionWith(changes map[string]string) map[string]string {
	values := map[string]string{
		VarEndereco:            ":8080",
		VarPublicURL:           "https://fastapply.test",
		VarPortalURL:           "https://fastapply.test",
		VarDatabaseURL:         "postgres://banco/fastapply",
		VarProxies:             "2",
		VarDiscordClientID:     "id",
		VarDiscordClientSecret: "segredo",
		VarDiscordServerID:     "42",
		VarDataKeys:            "k1:" + testKey,
	}
	maps.Copy(values, changes)
	return values
}

func TestCarregar(t *testing.T) {
	cfg, err := Carregar(ambiente(developmentWith(map[string]string{VarNivelLog: "debug"})))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Endereco != "127.0.0.1:8080" || cfg.NivelLog != slog.LevelDebug || !cfg.Discord.Fake ||
		cfg.PublicURL.String() != "http://localhost:8080" || cfg.PortalURL.String() != "http://localhost:5173" {
		t.Fatalf("configuração inesperada: %+v", cfg)
	}
}

func TestLimitsComeFromTheEnvironment(t *testing.T) {
	cfg, err := Carregar(ambiente(developmentWith(map[string]string{VarReadLimit: "200", VarWriteLimit: "50"})))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ReadLimit != 200 || cfg.WriteLimit != 50 {
		t.Errorf("limits = %d and %d, want 200 and 50", cfg.ReadLimit, cfg.WriteLimit)
	}
	cfg, _ = Carregar(ambiente(developmentWith(nil)))
	if cfg.ReadLimit != 0 || cfg.WriteLimit != 0 {
		t.Errorf("without the variables the limits are %d and %d, want 0 to keep the default", cfg.ReadLimit, cfg.WriteLimit)
	}
}

func TestCarregarUsaInfoQuandoNaoHaNivel(t *testing.T) {
	cfg, err := Carregar(ambiente(productionWith(nil)))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.NivelLog != slog.LevelInfo {
		t.Fatalf("nível = %v, esperado info", cfg.NivelLog)
	}
	if cfg.Discord != (Discord{ClientID: "id", ClientSecret: "segredo", ServerID: "42"}) || cfg.Proxies != 2 {
		t.Fatalf("configuração inesperada: %+v", cfg)
	}
}

func TestCarregarDizOQueEstaErradoSemMostrarValores(t *testing.T) {
	for nome, valores := range map[string]map[string]string{
		"ausente": {VarNivelLog: "valor-secreto"},
		"vazia":   {VarEndereco: "", VarNivelLog: "valor-secreto"},
	} {
		t.Run(nome, func(t *testing.T) {
			_, err := Carregar(ambiente(valores))
			if err == nil {
				t.Fatal("esperava erro")
			}
			for _, variavel := range []string{
				VarEndereco, VarNivelLog, VarPublicURL, VarPortalURL, VarDatabaseURL,
				VarDiscordClientID, VarDiscordClientSecret, VarDiscordServerID, VarProxies, VarDataKeys,
			} {
				if !strings.Contains(err.Error(), variavel) {
					t.Errorf("o erro não cita %s: %v", variavel, err)
				}
			}
			if strings.Contains(err.Error(), "valor-secreto") {
				t.Errorf("o erro mostra o valor: %v", err)
			}
		})
	}
}

func TestInvalidValuesAreRefusedWithoutBeingShown(t *testing.T) {
	const secret = "valor-secreto"
	for name, test := range map[string]struct {
		values   map[string]string
		variable string
	}{
		"unknown environment":        {developmentWith(map[string]string{VarEnvironment: secret}), VarEnvironment},
		"public URL is not a URL":    {developmentWith(map[string]string{VarPublicURL: secret}), VarPublicURL},
		"public URL with a password": {developmentWith(map[string]string{VarPublicURL: "http://a:" + secret + "@localhost"}), VarPublicURL},
		"portal URL with a path":     {developmentWith(map[string]string{VarPortalURL: "http://localhost/" + secret}), VarPortalURL},
		"fake is not a boolean":      {developmentWith(map[string]string{VarDiscordFake: secret}), VarDiscordFake},
		"proxies is not a number":    {productionWith(map[string]string{VarProxies: secret}), VarProxies},
		"address without a port":     {productionWith(map[string]string{VarEndereco: secret}), VarEndereco},
		"port is not a number":       {productionWith(map[string]string{VarEndereco: "127.0.0.1:" + secret}), VarEndereco},
		"port out of range":          {productionWith(map[string]string{VarEndereco: ":70000"}), VarEndereco},
		"server is not a number":     {productionWith(map[string]string{VarDiscordServerID: secret}), VarDiscordServerID},
		"proxies is negative":        {productionWith(map[string]string{VarProxies: "-1"}), VarProxies},
		"read limit is not a number": {developmentWith(map[string]string{VarReadLimit: secret}), VarReadLimit},
		"write limit is zero":        {developmentWith(map[string]string{VarWriteLimit: "0"}), VarWriteLimit},
		"data key is not a key":      {productionWith(map[string]string{VarDataKeys: "k1:" + secret}), VarDataKeys},
		"hosts differ":               {developmentWith(map[string]string{VarPortalURL: "http://127.0.0.1:5173"}), VarPortalURL},
		"production without https": {productionWith(map[string]string{
			VarPublicURL: "http://fastapply.test", VarPortalURL: "http://fastapply.test",
		}), VarPublicURL},
		"production on two origins": {productionWith(map[string]string{VarPublicURL: "https://fastapply.test:8443"}), VarPublicURL},
	} {
		t.Run(name, func(t *testing.T) {
			_, err := Carregar(ambiente(test.values))
			if err == nil {
				t.Fatal("expected an error")
			}
			if !strings.Contains(err.Error(), test.variable) {
				t.Errorf("the error does not name %s: %v", test.variable, err)
			}
			if strings.Contains(err.Error(), secret) {
				t.Errorf("the error shows the value: %v", err)
			}
		})
	}
}

func TestEveryInvalidVariableIsNamedAtOnce(t *testing.T) {
	_, err := Carregar(ambiente(productionWith(map[string]string{
		VarEndereco: "x", VarEnvironment: "x", VarDiscordServerID: "x",
	})))
	if err == nil {
		t.Fatal("expected an error")
	}
	for _, variable := range []string{VarEndereco, VarEnvironment, VarDiscordServerID} {
		if !strings.Contains(err.Error(), variable) {
			t.Errorf("the error does not name %s: %v", variable, err)
		}
	}
}

func TestFakeDiscordOnlyStartsInLocalDevelopment(t *testing.T) {
	for name, changes := range map[string]map[string]string{
		"production":         {VarEnvironment: "producao"},
		"environment absent": {VarEnvironment: ""},
		"listens on all":     {VarEndereco: "0.0.0.0:8080"},
		"listens on any":     {VarEndereco: ":8080"},
		"public address":     {VarPublicURL: "http://fastapply.test", VarPortalURL: "http://fastapply.test"},
	} {
		t.Run(name, func(t *testing.T) {
			_, err := Carregar(ambiente(developmentWith(changes)))
			if err == nil || !strings.Contains(err.Error(), VarDiscordFake) {
				t.Fatalf("expected an error about %s, got %v", VarDiscordFake, err)
			}
		})
	}
}

func TestFakeDiscordListensOnAllAddressesOnlyInAContainer(t *testing.T) {
	cfg, err := Carregar(ambiente(developmentWith(map[string]string{
		VarEndereco: "0.0.0.0:8080", VarInContainer: "true",
	})))
	if err != nil || cfg.Endereco != "0.0.0.0:8080" {
		t.Fatalf("expected the container to listen on 0.0.0.0:8080, got %q and %v", cfg.Endereco, err)
	}
	for name, changes := range map[string]map[string]string{
		"not in a container": {VarEndereco: "0.0.0.0:8080", VarInContainer: "false"},
		"any address":        {VarEndereco: ":8080", VarInContainer: "true"},
		"public address":     {VarEndereco: "0.0.0.0:8080", VarInContainer: "true", VarPublicURL: "http://fastapply.test", VarPortalURL: "http://fastapply.test"},
	} {
		t.Run(name, func(t *testing.T) {
			_, err := Carregar(ambiente(developmentWith(changes)))
			if err == nil || !strings.Contains(err.Error(), VarDiscordFake) {
				t.Fatalf("expected an error about %s, got %v", VarDiscordFake, err)
			}
		})
	}
}

func TestInContainerMustBeABoolean(t *testing.T) {
	_, err := Carregar(ambiente(developmentWith(map[string]string{VarInContainer: "sim"})))
	if err == nil || !strings.Contains(err.Error(), VarInContainer) {
		t.Fatalf("expected an error about %s, got %v", VarInContainer, err)
	}
}
