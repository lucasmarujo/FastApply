# ADR-0024 — Sequência de entrega e fatias verticais

- **Status:** Aceita
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q19

## Contexto

A Issue #13 cobre conta e LGPD, protocolo do robô, IA local, Mentor, MCP e governança. Implementar tudo em um único PR concentra risco e revisão; implementar primeiro todo o backend e só depois clientes atrasa a descoberta de problemas de integração. O fluxo do repositório usa ADR → cards por squad. A revisão da MARGARET recomendou organizar a sequência pelas dependências que bloqueiam várias equipes, sem exigir que todas esperem a etapa anterior terminar.

## Decisão

1. Primeiro é entregue o **PR de decisões** (ADRs, `PRODUTO.md` e `.specs/STATE.md`), sem código funcional.
2. Depois, a implementação segue fatias verticais em oito etapas macro, mantendo a Issue #13 como guarda-chuva até todos os critérios v1 passarem:

| Etapa | Entrega | Dependências |
| --- | --- | --- |
| 1 | PR de decisões (documental) | — |
| 2 | Fundação: conta, sessão, criptografia, migrações e LGPD | 1 |
| 3 | Contrato central: OpenAPI do protocolo, modelo de tarefas, estados, autorização e idempotência | 1 e 2 |
| 4 | Integração vertical: robô + API + portal com fluxo real de uma candidatura | 2 e 3 |
| 5 | IA local e rubrica: adaptadores, isolamento, avaliação e golden tests | 3 (e integração com 4) |
| 6 | Mentor: integração externa, cotas, fallback e fallback determinístico | 2, 3 e 5 |
| 7 | MCP: cliente local e ferramentas autorizadas | 3 e 4 |
| 8 | Governança e validação final: CI, CODEOWNERS, rulesets e testes ponta a ponta | 2 a 7 (preparação pode começar antes) |

3. Cada card de implementação deve ter contrato OpenAPI/ADR correspondente, migração quando aplicável e testes; nenhum card cliente/robô começa antes do contrato que ele consome.
4. O fluxo de entrega de contato com recrutador da Issue #34 depende da Issue #13 e do envio confirmado. Deve partir da autorização de contato já integrada pelo PR #90, conforme a [ADR-0020](0020-prs-existentes-e-convergencia.md).

### Fatias verticais e dependências para os próximos cards

| Fatia | Escopo mínimo | Depende de | Squads prováveis |
| --- | --- | --- | --- |
| **F0 — Decisões** | ADRs 0009–0025, atualização de `PRODUTO.md`/`.specs/STATE.md` | — | Devops |
| **F1 — Fundação** | Conta própria e Argon2id, verificação/recuperação via `email.Sender`, sessão 30 dias/CSRF/rate limits, chaveiro AES-256-GCM, migrações base, exportação/exclusão LGPD, auditoria residual e runbook de backup/restore, com o contrato OpenAPI das rotas de conta/LGPD antes dos cards correspondentes | F0 | Backend, Frontend, Devops |
| **F2 — Contrato e núcleo do protocolo** | OpenAPI 3.1 do protocolo e tipos gerados, modelo v1, fila PostgreSQL com lease, pulso, pareamento/credencial, tarefas/eventos/idempotência, permissão de envio e tetos | F1; decisões 0010–0013 | Backend, IA, Frontend |
| **F3 — Integração vertical** | Fluxo real busca → adaptação → revisão → envio → resultado → verificação; extensão de `Etapa`; portal com candidaturas reais (#87 ajustado); robô cliente do protocolo; contato via Gmail local com validação e permissão (#90 convergido) | F2; contratos de tarefa/envio; ADR-0012/0013/0020 | Backend, IA, Frontend |
| **F4 — IA local e rubrica** | Adaptadores Claude Code/Codex, isolamento sandbox testado, envelope JSON validado, rubrica declarativa versionada, ATS oficial no backend, golden tests backend ↔ robô | F2; ADR-0019/0022; integra-se ao fluxo de F3 | IA, Backend |
| **F5 — Mentor** | Groq principal, OpenRouter fallback, circuit breakers independentes, hard caps/validação, resumo minimizado, fallback ATS+gaps, tela do Mentor com aviso de serviço externo | F2; F4 (ATS oficial); ADR-0018; rotas do Mentor no OpenAPI antes dos cards | Backend, Frontend, IA |
| **F6 — MCP** | Tokens pessoais `fa_mcp_...`, rotas de gestão/tokens, `backend/cmd/mcp` stdio oficial, cinco ferramentas e tela de conexão/desconexão | F2/F3; ADR-0021; rotas no OpenAPI | Backend, IA, Frontend |
| **F7 — Governança e validação final** | Remover filtros `paths` de `pull_request`, `.github/CODEOWNERS`, rulesets em `main`/`dev`, 2 aprovações em caminhos protegidos, testes ponta a ponta e conferência dos critérios v1 | Pode preparar desde F1; enforcement final depende de F1–F6 | Devops, Backend, IA, Frontend |

5. As dependências acima não impedem trabalho paralelo quando o contrato estiver fechado, mas bloqueiam o início de clientes/robô/MCP que dependam de rotas ou payloads ainda não definidos.
6. Os PRs #85, #88 e #90 já integram a `dev`; o #87 permanece aberto e sua convergência segue a [ADR-0020](0020-prs-existentes-e-convergencia.md).

### Mudanças de 2026-12-29

7. O login do v1 continua pelo Discord ([ADR-0009](0009-conta-propria-e-substituicao-do-ad-001.md) adiada). A conta própria, a verificação de e-mail e a recuperação de senha saem da F1, e a F2 não espera por elas.
8. O pareamento e a credencial do robô, da F2, e as rotas de contato com o recrutador, da F3, foram entregues. O restante de cada fatia segue em cards próprios, que substituem a Issue #13 como guarda-chuva.

## Consequências

- A Issue #13 fecha com as decisões registradas e o pareamento entregue. O que falta do v1 é acompanhado pelos cards das fatias.
- Os cards devem ser abertos seguindo `docs/cards.md`, com critérios de aceite testáveis e dependências explícitas.
- Nenhum código funcional foi implementado por esta ADR; ela apenas fixa a ordem e as dependências.

## Ressalvas

- O recorte exato de cada card (quantidade, tamanho e numeração) será definido no planejamento dos squads.
- A ordem dentro de cada fatia pode ser ajustada desde que respeite as dependências e os contratos decididos.
