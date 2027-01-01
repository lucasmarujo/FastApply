# Comandos do FastApply. Rode `make help` para ver a lista.
# O Makefile só chama os comandos de cada parte: as regras ficam no package.json e no Go.
# No Windows, rode no Git Bash (veja o README).

SHELL := sh
.DEFAULT_GOAL := help
GOLANGCI_VERSAO := v2.16.0
PARTES := frontend backend robo

.PHONY: help setup requisitos up down logs lint format format-check typecheck test check \
	$(foreach p,$(PARTES),lint-$(p) format-$(p) format-check-$(p) typecheck-$(p) test-$(p) check-$(p))

help: ## Mostra esta lista de comandos
	@echo "Uso: make <comando>. Para rodar em uma parte, acrescente -frontend, -backend ou -robo (ex.: make test-frontend)."
	@echo
	@awk 'BEGIN {FS = ":.*## "} /^[a-z<>-]+:.*## / {printf "  %-22s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

# ---------- Ambiente ----------

setup: requisitos ## Cria os .env que faltam e instala as dependências
	@for d in . backend apply_automation; do \
	  if [ -f "$$d/.env" ]; then echo "mantido: $$d/.env"; \
	  else cp "$$d/.env.example" "$$d/.env" && echo "criado:  $$d/.env"; novos="$$novos $$d/.env"; fi; \
	done; \
	chave=$$(sed -n 's/^CHAVES_DADOS=\([^[:space:]]\{1,\}\).*/\1/p' .env backend/.env | head -n 1); \
	[ -n "$$chave" ] || chave="dev:$$(node -p 'crypto.randomBytes(32).toString("base64")')"; \
	for f in $$novos; do \
	  sed "s|^CHAVES_DADOS=.*|CHAVES_DADOS=$$chave|" "$$f" > "$$f.tmp" && mv "$$f.tmp" "$$f"; \
	done; \
	for f in .env backend/.env; do \
	  grep -q '^CHAVES_DADOS=[^[:space:]]' "$$f" || echo "FALTA em $$f: CHAVES_DADOS. Veja backend/README.md"; \
	done
	cd frontend && npm ci
	cd apply_automation && npm ci
	cd backend && go mod download
	@echo "Pronto. Rode make up para subir o portal, a API e o banco."

requisitos: ## Confere se Node, Go, Docker e golangci-lint estão instalados
	@falta=0; \
	confere() { command -v "$$1" >/dev/null 2>&1 || { echo "FALTA: $$1. Instale em $$2"; falta=1; }; }; \
	confere node https://nodejs.org/; \
	confere npm https://nodejs.org/; \
	confere go https://go.dev/dl/; \
	confere docker https://www.docker.com/products/docker-desktop/; \
	confere golangci-lint "https://github.com/golangci/golangci-lint/releases/tag/$(GOLANGCI_VERSAO) - use a $(GOLANGCI_VERSAO)"; \
	if [ $$falta -ne 0 ]; then exit 1; fi; echo "Nenhum programa faltando."

up: ## Sobe portal, API e banco e acompanha as mudanças
	docker compose up --watch

down: ## Desliga tudo. Os dados do banco continuam guardados
	docker compose down

logs: ## Mostra os logs. Um serviço só: make logs S=api
	docker compose logs -f $(S)

# ---------- Qualidade ----------
# Cada comando tem a versão de uma parte só: make test-frontend, make lint-backend...

lint: $(addprefix lint-,$(PARTES)) ## Procura erros comuns
format: $(addprefix format-,$(PARTES)) ## Arruma o estilo (MUDA arquivos)
format-check: $(addprefix format-check-,$(PARTES)) ## Confere o estilo, sem mudar nada
typecheck: $(addprefix typecheck-,$(PARTES)) ## Confere os tipos (no Go, compila)
test: $(addprefix test-,$(PARTES)) ## Roda os testes (o backend precisa do banco no ar)

check: ## Roda todas as verificações sem mudar arquivos e diz qual parte falhou
	@falhou=""; \
	for p in $(PARTES); do \
	  echo "==> check-$$p"; \
	  $(MAKE) --no-print-directory check-$$p || falhou="$$falhou $$p"; \
	done; \
	if [ -n "$$falhou" ]; then echo "FALHOU:$$falhou"; exit 1; fi; \
	echo "Tudo certo em: $(PARTES)"

$(addprefix check-,$(PARTES)): check-%: lint-% format-check-% typecheck-% test-% ;

# Portal e robô usam os scripts do npm.
NPM_DIR_frontend := frontend
NPM_DIR_robo := apply_automation

lint-frontend lint-robo: lint-%:
	cd $(NPM_DIR_$*) && npm run lint
format-frontend format-robo: format-%:
	cd $(NPM_DIR_$*) && npm run format
format-check-frontend format-check-robo: format-check-%:
	cd $(NPM_DIR_$*) && npm run format:check
typecheck-frontend typecheck-robo: typecheck-%:
	cd $(NPM_DIR_$*) && npm run typecheck
test-frontend test-robo: test-%:
	cd $(NPM_DIR_$*) && npm test

# API em Go, com os mesmos comandos da CI.
lint-backend:
	cd backend && go vet ./... && golangci-lint run ./...
format-backend:
	cd backend && golangci-lint fmt ./...
format-check-backend:
	cd backend && golangci-lint fmt --diff ./...
typecheck-backend:
	cd backend && go build ./...
test-backend:
	cd backend && go test -race -cover ./...
