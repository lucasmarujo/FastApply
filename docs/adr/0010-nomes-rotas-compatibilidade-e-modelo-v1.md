# ADR-0010 — Nomes, rotas, compatibilidade e modelo v1

- **Status:** Aceita com ressalvas
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q2, Q6, backfill de candidaturas legadas e campo `arquivada`

## Contexto

O repositório já tem rotas públicas `/v1/applications` e `/v1/interviews` e tabelas em inglês (`account`, `session`, `application`, `application_stage`, `interview`). O `AD-005` determina código e rotas em inglês, com campos do JSON em português; o `AD-006` preserva os nomes do contrato de candidaturas e datas em milissegundos Unix.

A Issue #13 descreve entidades em português (`conta`, `dispositivo_robo`, `vaga`, `tarefa`, `permissao_envio` etc.). Renomear tabelas e rotas agora quebraria contratos e clientes existentes. Candidaturas antigas e manuais também podem não ter vaga vinculada.

## Decisão

### Rotas e tabelas preservadas

1. As rotas públicas `/v1/applications` e `/v1/interviews` são preservadas.
2. As tabelas atuais em inglês são preservadas: `account`, `session`, `application`, `application_stage`, `interview`.
3. As novas entidades seguem a convenção inglesa já adotada pelo repositório.
4. O mapeamento entre os nomes conceituais da Issue #13 e os nomes persistentes fica registrado nesta ADR:

| Nome conceitual | Nome persistente/API |
| --- | --- |
| conta | `account` |
| sessão | `session` |
| dispositivo do robô | `robot_device` |
| preferências de busca | `search_preferences` |
| perfil de respostas | `answer_profile` |
| currículo base | `base_resume` |
| vaga | `job` |
| candidatura | `application` |
| histórico de etapas | `application_stage` |
| tarefa | `task` |
| evento de tarefa | `task_event` |
| permissão de envio | `application_send_permission` |
| contato com recrutador | `recruiter_contact` |
| auditoria | `audit_log` |

### Candidaturas sem vaga

5. `application.vaga_id` é anulável. `vaga_id` é a exceção explícita de nome de coluna SQL registrada na Q6; o nome no JSON seguirá o OpenAPI, sem renomear campos já publicados.
6. `vaga_id` é obrigatório nas candidaturas originadas de vaga pelo robô ou pelo protocolo.
7. Candidaturas manuais e legadas podem permanecer com `vaga_id` nulo.
8. Não são fabricados identificadores externos falsos e não existe uma segunda tabela de funil para candidaturas sem vaga.
9. **Não há backfill automático de vagas no v1.** Eventual enriquecimento posterior de candidaturas legadas é opcional e exige nova ADR.

### Campo `arquivada`

10. `arquivada` permanece como booleano ortogonal à etapa durante toda a v1, como fachada de compatibilidade.
11. Sua remoção só pode ocorrer em v2, com ADR e migração específicas.

### Nomes de campos e datas

12. O `AD-005` e o `AD-006` continuam ativos: código, rotas e tabelas em inglês; campos do JSON, variáveis de ambiente e mensagens para pessoas em português; contratos existentes de candidaturas e entrevistas preservados, salvo extensões aditivas.

## Consequências

- As migrações do v1 estendem o schema sem renomear as tabelas existentes.
- As novas entidades devem aparecer no contrato OpenAPI com os nomes acima antes da implementação.
- O frontend e o robô não precisam trocar de rota por causa da Issue #13.
- Candidaturas legadas e manuais continuam válidas sem vaga associada.

## Ressalvas

- A extensão aditiva do enum de etapas está na [ADR-0013](0013-ciclo-de-vida-da-candidatura-e-envio-desconhecido.md).
- O contrato de cada nova entidade, incluindo campos e respostas, será detalhado no OpenAPI conforme a [ADR-0025](0025-contratos-http-e-tipos-openapi.md).
- Este ADR não cria migrações nesta etapa.
