# Decisões arquiteturais do FastApply

Este diretório guarda as ADRs (Architecture Decision Records) do FastApply. Os status dos ADRs 0009–0025 registram o resultado da rodada de decisões da Issue #13; não substituem a aprovação formal dos mantenedores no PR documental nem indicam que os contratos, controles ou políticas já foram implantados. A matriz abaixo registra a rastreabilidade disponível para Q1–Q20.

As decisões já registradas em [`.specs/STATE.md`](../../.specs/STATE.md) usam identificadores `AD-001` a `AD-011`. Para não colidir com esses identificadores, as ADRs da Issue #13 usam o prefixo `ADR-` e começam em `ADR-0009`.

## Índice

| ADR | Tema | Decisões cobertas |
| --- | --- | --- |
| [ADR-0009](0009-conta-propria-e-substituicao-do-ad-001.md) | Conta própria e substituição do AD-001 (adiada) | Q1, base de Q3/Q17 |
| [ADR-0010](0010-nomes-rotas-compatibilidade-e-modelo-v1.md) | Nomes, rotas, compatibilidade e modelo v1 | Q2, Q6, backfill e `arquivada` |
| [ADR-0011](0011-migracao-das-contas-discord.md) | Migração das contas Discord (adiada) | Q3, Q17 |
| [ADR-0012](0012-robo-cliente-do-protocolo-e-api-fonte-de-verdade.md) | Robô cliente do protocolo e API como fonte de verdade | Q4 e invariantes do protocolo robô ↔ API |
| [ADR-0013](0013-ciclo-de-vida-da-candidatura-e-envio-desconhecido.md) | Ciclo de vida da candidatura e envio desconhecido | Q5 |
| [ADR-0014](0014-criptografia-de-campos-sensiveis-e-chaveiro.md) | Criptografia de campos sensíveis e chaveiro | Q7 |
| [ADR-0015](0015-email-transacional-smtp-e-captura-local.md) | E-mail transacional via SMTP e captura local | Q8 |
| [ADR-0016](0016-lgpd-exclusao-auditoria-e-backup.md) | LGPD: exclusão, auditoria residual e backup | Q9, Q9b, Q15 |
| [ADR-0017](0017-governanca-de-branches-ci-e-codeowners.md) | Governança de branches, CI e CODEOWNERS | Q10, Q11, Q11a, Q11b |
| [ADR-0018](0018-mentor-provedores-configuracao-e-limites.md) | Mentor: provedores, configuração, limites e resiliência | Q12, hard caps, modelos e URLs |
| [ADR-0019](0019-adaptadores-locais-de-ia-e-isolamento.md) | Adaptadores locais de IA e isolamento real | Q13 |
| [ADR-0020](0020-prs-existentes-e-convergencia.md) | PRs existentes e convergência do trabalho em andamento | Q14 |
| [ADR-0021](0021-mcp-local-via-stdio-e-tokens-pessoais.md) | MCP local via stdio e tokens pessoais | Q16 |
| [ADR-0022](0022-rubrica-declarativa-ats-oficial-e-golden-tests.md) | Rubrica declarativa, ATS oficial e golden tests | Q18 |
| [ADR-0023](0023-politica-de-notas-e-modo-automatico.md) | Política de notas e modo automático | Q20 |
| [ADR-0024](0024-sequencia-de-entrega-e-fatias-verticais.md) | Sequência de entrega e fatias verticais | Q19 e dependências dos próximos cards |
| [ADR-0025](0025-contratos-http-e-tipos-openapi.md) | Contratos HTTP e tipos OpenAPI | Contrato-first, OpenAPI 3.1 e `openapi-typescript` |

## Rastreabilidade das decisões

| Decisão | ADR principal | Observação |
| --- | --- | --- |
| Q1 | [ADR-0009](0009-conta-propria-e-substituicao-do-ad-001.md) | Adiada em 2026-12-29: o v1 mantém o `AD-001`, login pelo Discord. |
| Q2 | [ADR-0010](0010-nomes-rotas-compatibilidade-e-modelo-v1.md) | Preserva rotas e tabelas atuais; novas entidades em inglês. |
| Q3, Q17 | [ADR-0011](0011-migracao-das-contas-discord.md) | Adiada junto com a ADR-0009. |
| Q4 | [ADR-0012](0012-robo-cliente-do-protocolo-e-api-fonte-de-verdade.md) | API é a fonte de verdade; robô é cliente. |
| Q5 | [ADR-0013](0013-ciclo-de-vida-da-candidatura-e-envio-desconhecido.md) | Etapas aditivas e separação entre autorização, tentativa e resultado. |
| Q6 | [ADR-0010](0010-nomes-rotas-compatibilidade-e-modelo-v1.md) | `vaga_id` anulável e sem backfill automático no v1. |
| Q7 | [ADR-0014](0014-criptografia-de-campos-sensiveis-e-chaveiro.md) | AES-256-GCM com chaveiro versionado por ambiente. |
| Q8 | [ADR-0015](0015-email-transacional-smtp-e-captura-local.md) | SMTP atrás de `email.Sender`, com captura local em dev/testes. |
| Q9, Q9b, Q15 | [ADR-0016](0016-lgpd-exclusao-auditoria-e-backup.md) | Exclusão imediata, auditoria residual em allowlist e backup de 7 dias. |
| Q10, Q11, Q11a, Q11b | [ADR-0017](0017-governanca-de-branches-ci-e-codeowners.md) | Rulesets em `main` e `dev`; CODEOWNERS por caminho. |
| Q12 | [ADR-0018](0018-mentor-provedores-configuracao-e-limites.md) | Groq principal, OpenRouter fallback e hard caps. |
| Q13 | [ADR-0019](0019-adaptadores-locais-de-ia-e-isolamento.md) | Preferência por dispositivo e sandbox fail-closed. |
| Q14 | [ADR-0020](0020-prs-existentes-e-convergencia.md) | PRs abertos e convergência para o protocolo único. |
| Q16 | [ADR-0021](0021-mcp-local-via-stdio-e-tokens-pessoais.md) | MCP stdio, token pessoal e cinco ferramentas. |
| Q18 | [ADR-0022](0022-rubrica-declarativa-ats-oficial-e-golden-tests.md) | Backend dono da nota oficial; nota do agente é auxiliar. |
| Q19 | [ADR-0024](0024-sequencia-de-entrega-e-fatias-verticais.md) | PR de decisões antes dos cards por fatia vertical. |
| Q20 | [ADR-0023](0023-politica-de-notas-e-modo-automatico.md) | Faixas completas em décimos e limiar mínimo de 6,0. |

## Escopo deste pacote

Este pacote é **documental**. As ADRs registram decisões e contratos futuros, mas não criam endpoints, migrações, workflows, CODEOWNERS, rulesets nem código funcional. A criação desses artefatos pertence às fatias descritas na [ADR-0024](0024-sequencia-de-entrega-e-fatias-verticais.md) e depende da autorização e do fluxo de cards do repositório.
