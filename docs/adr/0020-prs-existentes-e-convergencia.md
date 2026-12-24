# ADR-0020 — PRs existentes e convergência do trabalho em andamento

- **Status:** Aceita
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q14

## Contexto

Há trabalho aberto relacionado ao tema em branches/PRs fora da branch atual: #85 (`fix/robo`: `--seco` antes do envio), #88 (`fix/robo`: carregar `.env` nos comandos), #87 (`frontend`: integração de candidaturas reais, base `dev`) e #90 (`backend`: autorizar contato com recrutador e registrar resultado, base `main`, ligado ao card #34). A Issue #13 redefine autenticação, permissão de envio, contato e fonte de verdade.

## Decisão

1. Os PRs **#85 e #88** seguem o fluxo normal de revisão e merge.
2. O PR **#87** é preservado como base ajustável para a integração do portal; seu cliente/API será ajustado ao contrato v1, sem descartar o trabalho útil.
3. O PR **#90** e o trabalho de contato convergem para o protocolo único de permissão/contato. Não podem existir duas autorizações de envio concorrentes nem implementações duplicadas de contato.
4. Nenhuma alteração em PRs, branches ou issues é feita por este pacote documental.

## Consequências

- A integração do portal deve consumir o contrato OpenAPI v1 e preservar as rotas/tabelas atuais conforme a [ADR-0010](0010-nomes-rotas-compatibilidade-e-modelo-v1.md).
- A parte de contato do #90 deve ser incorporada/supersedida pelo protocolo de `application_send_permission`, `recruiter_contact` e tetos, sem segunda via de autorização.
- O alinhamento desses PRs ocorre nos cards de integração vertical e contato da [ADR-0024](0024-sequencia-de-entrega-e-fatias-verticais.md).

## Ressalvas

- O estado de cada PR pode mudar antes da implementação; o alinhamento ao contrato v1 deve ser reavaliado no card correspondente.
- Este ADR não faz merge, rebase, fechamento nem comentário em PR.
