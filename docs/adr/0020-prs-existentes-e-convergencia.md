# ADR-0020 — PRs existentes e convergência do trabalho em andamento

- **Status:** Aceita
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q14

## Contexto

Os PRs #85 (`--seco` antes do envio), #88 (carregar `.env` nos comandos) e #90 (autorizar contato com recrutador e registrar resultado, ligado ao card #34) já foram integrados à `dev`. O PR #87 (integração de candidaturas reais) permanece aberto. A Issue #13 propõe autenticação, permissão de envio de candidaturas e fonte de verdade para o protocolo.

## Decisão

1. Os PRs **#85, #88 e #90** já integram a `dev`; o protocolo futuro deve partir do comportamento existente.
2. O PR **#87** é preservado como base ajustável para a integração do portal; seu cliente/API será ajustado ao contrato v1, sem descartar o trabalho útil.
3. O `contact.Reserve` do #90 já concede a autorização única para enviar um contato com recrutador: a primeira reserva devolve `allowed=true`, enquanto a repetição da chave não concede novo envio. O protocolo de `application_send_permission` proposto para **envio da candidatura** deve reutilizar as mesmas garantias de idempotência, posse e tetos, sem substituir `contact.Reserve` nem criar uma segunda autorização para contato.
4. Nenhuma alteração em PRs, branches ou issues é feita por este pacote documental.

## Consequências

- A integração do portal deve consumir o contrato OpenAPI v1 e preservar as rotas/tabelas atuais conforme a [ADR-0010](0010-nomes-rotas-compatibilidade-e-modelo-v1.md).
- A implementação futura de `application_send_permission` deve autorizar o envio da candidatura; `contact.Reserve` continua sendo a autorização de envio do contato com recrutador, sem duas vias concorrentes para a mesma operação.
- O alinhamento desses PRs ocorre nos cards de integração vertical e contato da [ADR-0024](0024-sequencia-de-entrega-e-fatias-verticais.md).

## Ressalvas

- O estado de cada PR pode mudar antes da implementação; o alinhamento ao contrato v1 deve ser reavaliado no card correspondente.
- Este ADR não faz merge, rebase, fechamento nem comentário em PR.
