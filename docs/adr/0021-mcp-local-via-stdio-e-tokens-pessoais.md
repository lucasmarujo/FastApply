# ADR-0021 — MCP local via stdio e tokens pessoais

- **Status:** Aceita
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q16

## Contexto

A Issue #13 exige um servidor MCP em Go com SDK oficial, binário separado em `backend/cmd/mcp`, autenticação por token pessoal no v1 e cinco ferramentas. OAuth fica para depois. O MCP deve respeitar permissões, pausas e tetos da API, sem acesso direto ao banco.

## Decisão

### Transporte e arquitetura

1. O MCP é um **binário Go separado** em `backend/cmd/mcp`, usando o **SDK oficial de MCP para Go**.
2. O transporte no v1 é **stdio local**: o cliente de IA executa o binário e se comunica por entrada/saída padrão.
3. O binário recebe a URL da API e o token pessoal por configuração local do cliente de IA (variável de ambiente ou equivalente do cliente).
4. O MCP fala com a API por **HTTPS** como cliente; nunca acessa o banco nem reimplementa regras de negócio.

### Token pessoal

5. O token tem formato `fa_mcp_...`, 256 bits de aleatoriedade, e é gerado no portal.
6. O token é exibido **uma única vez**; o servidor guarda apenas o hash SHA-256.
7. O token tem rótulo, escopos `leitura` e `criar_tarefa`, validade padrão de **90 dias** renovável, pode ser revogado a qualquer momento, registra último uso e é auditado.
8. O token está sujeito aos mesmos tetos, pausas, permissões e limites do portal.
9. OAuth completo não entra no v1.

### Ferramentas

10. O v1 expõe cinco ferramentas:
    - `buscar_vagas` — lê vagas com nota de aderência;
    - `listar_candidaturas` — lê candidaturas e etapas;
    - `analisar_curriculo` — lê nota de ATS e gaps;
    - `adaptar_curriculo` — solicita a adaptação do currículo para uma vaga;
    - `enviar_candidatura` — solicita o envio da candidatura.
11. `enviar_candidatura` exige confirmação explícita da pessoa para a candidatura identificada. A API aplica a mesma elegibilidade por nota e aprovação do portal, conforme a [ADR-0023](0023-politica-de-notas-e-modo-automatico.md); ter o modo automático ligado não substitui essa verificação. O contrato deve ligar a confirmação à candidatura e à operação solicitada.
12. O MCP não fura teto, pausa nem permissão de envio; a API continua sendo a autoridade que valida e autoriza.

## Consequências

- O backend precisa de endpoints para criar, listar, revogar e auditar tokens pessoais e para as operações expostas pelo MCP; essas rotas entram no OpenAPI conforme a [ADR-0025](0025-contratos-http-e-tipos-openapi.md).
- O portal precisa de uma tela de conexão/desconexão e gestão de tokens MCP.
- Testes devem cobrir autenticação por token, hash, expiração, revogação, escopos, isolamento entre contas e bloqueio por teto/pausa/permissão.

## Ressalvas

- Os caminhos e payloads exatos das rotas de tokens e das operações MCP serão fixados no OpenAPI antes dos cards de cliente/servidor.
- O nome exato do arquivo/configuração local do cliente de IA não é fixado por este ADR.
- Este ADR não cria `backend/cmd/mcp`, tokens nem endpoints nesta etapa.
