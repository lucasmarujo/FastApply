# ADR-0025 — Contratos HTTP e tipos OpenAPI

- **Status:** Aceita com ressalvas
- **Data:** 2026-12-24
- **Decisões relacionadas:** contrato-first, rotas já fixadas, rotas futuras e geração de tipos do frontend
- **Relacionada a:** `AD-007` e [ADR-0012](0012-robo-cliente-do-protocolo-e-api-fonte-de-verdade.md)

## Contexto

A Issue #13 fixa parte das rotas do protocolo robô, mas ainda faltam os contratos de conta, pareamento/dispositivos, LGPD, tokens MCP e Mentor. O `AD-007` determina que o contrato da API mora em `backend/api/openapi.yaml` e é conferido por teste; documentos à parte apontam para ele. O frontend não deve manter tipos manuais divergentes do contrato.

## Decisão

### Contrato-first

1. O contrato HTTP é OpenAPI 3.1 em `backend/api/openapi.yaml`, fonte única do contrato, conforme o `AD-007`.
2. Antes de qualquer card de cliente, robô ou MCP, o OpenAPI e a ADR correspondente definem todas as rotas, payloads, respostas, erros e códigos aplicáveis.
3. Erros seguem RFC 9457 (`application/problem+json`) com `codigo` estável em português sem acento; campos podem ser adicionados de forma aditiva na v1.
4. Mudanças na v1 são aditivas. Clientes do novo protocolo toleram campos adicionais em respostas; enums desconhecidos viram estado genérico no robô. A validação de pedidos dos endpoints existentes não muda. Payload de tarefa tem versão própria.
5. Testes do backend validam as respostas reais contra o OpenAPI.

### Rotas já fixadas pelo protocolo

6. Já estão definidas para o OpenAPI:
   - `POST /v1/robo/tarefas/reivindicar`
   - `POST /v1/robo/pulso`
   - `PUT /v1/robo/tarefas/{id}/resultado`
   - `POST /v1/robo/tarefas/{id}/eventos`
   - `POST /v1/robo/candidaturas/{id}/permissao-envio`
7. As rotas existentes `/v1/applications` e `/v1/interviews` são preservadas conforme a [ADR-0010](0010-nomes-rotas-compatibilidade-e-modelo-v1.md). As rotas do robô listadas acima são exceções explícitas ao padrão de rotas em inglês do `AD-005`; não determinam nomes SQL.

   Com o pareamento, em 2026-12-29, entraram na mesma família `POST /v1/robo/pareamento`, `POST /v1/robo/contatos` e `PUT /v1/robo/contatos/{id}/resultado`. As rotas da pessoa sobre os robôs dela seguem o padrão em inglês, em `/v1/robot-devices`.

### Rotas e contratos a fechar no mesmo artefato

8. As rotas de LGPD, tokens MCP e Mentor ainda precisam ser especificadas no OpenAPI antes dos cards correspondentes.
9. Os payloads JSON exatos dos cinco tipos de tarefa (`buscar_vagas`, `adaptar_curriculo`, `enviar_candidatura`, `contatar_recrutador`, `verificar_envio`) e os códigos de erro do protocolo também entram no OpenAPI.
10. Este ADR não inventa caminhos ou campos que ainda não foram decididos; apenas registra a obrigação de fechá-los no contrato antes da implementação.

### Tipos do frontend

11. Os tipos do frontend são gerados com **`openapi-typescript`** para um arquivo versionado em `frontend/src/api/`.
12. A CI confere se o arquivo gerado está atualizado em relação ao OpenAPI (`git diff --exit-code`); divergência falha o check.
13. O frontend não pode consumir tipos manuais divergentes do contrato.

## Consequências

- O card de contrato central (F2) deve entregar o OpenAPI atualizado, os testes de contrato e os tipos gerados.
- Alterações futuras no contrato exigem regenerar os tipos do frontend e passar na verificação de CI.
- A ausência de uma rota no OpenAPI bloqueia o card de cliente/robô/MCP que depende dela.

## Ressalvas

- As rotas e payloads ainda não escritos permanecem como pendência de contrato a ser fechada antes da implementação, não como decisão em aberto deste ADR.
- Este ADR não altera `backend/api/openapi.yaml` nem gera tipos nesta etapa.
