# Contrato Agent Local → API FastApply

## 1. Objetivo

Definir o protocolo de comunicação entre o Agent Local, instalado no computador da pessoa usuária, e a API central do FastApply.

O contrato estabelece como o Agent realiza autenticação, informa sua disponibilidade, recebe tarefas, envia atualizações e registra resultados.

## 2. Arquitetura de comunicação

- **Agent Local:** aplicação executada no computador da pessoa usuária.
- **API FastApply:** servidor responsável por autenticação, autorização, gerenciamento de tarefas e persistência dos dados.

O Agent é sempre responsável por iniciar as requisições HTTP.

A API não estabelece conexões diretas com o Agent.

A comunicação utiliza requisições periódicas iniciadas pelo Agent.

## 3. Princípios obrigatórios

1. O Agent inicia todas as comunicações com a API.
2. Credenciais, cookies e sessões das plataformas permanecem no computador da pessoa usuária.
3. Nenhuma candidatura pode ser enviada em duplicidade.
4. O envio final de uma candidatura exige autorização explícita da API.
5. CAPTCHA deve ser resolvido pela pessoa usuária.
6. O Agent não pode inventar respostas para formulários.
7. Se faltar informação necessária, a execução deve ser interrompida e solicitar intervenção humana.
8. Se houver interrupção durante o envio de uma candidatura, o estado deve ser registrado como `unknown`, sem reenvio automático.
9. Resultados finais devem aceitar processamento idempotente.
10. A API identifica o proprietário do Agent exclusivamente pela identidade associada à credencial autenticada. Nenhum endpoint aceita `user_id` fornecido pelo Agent para definir propriedade ou autorização de acesso.
11. A atribuição de tarefas deve ser atômica. Uma tarefa reservada para um Agent não pode ser disponibilizada simultaneamente para outro Agent.
12. A expiração de uma reserva deve seguir uma política de recuperação. Tarefas relacionadas ao envio de candidaturas não podem ser executadas novamente automaticamente quando o resultado anterior for desconhecido.
13. Toda autorização de envio deve estar vinculada a uma candidatura, tarefa e Agent específicos.
14. A autorização deve possuir validade limitada e ser utilizada uma única vez.
15. Após a expiração, o Agent deverá solicitar nova autorização. Antes de concedê-la, a API verificará duplicidade e limite diário.
16.  Operações críticas devem utilizar `idempotency_key` para impedir efeitos duplicados.
17. A API deve armazenar o resultado da primeira execução e devolvê-lo em requisições repetidas com a mesma chave e os mesmos dados.
18. A reutilização da mesma chave com dados diferentes deve ser rejeitada com HTTP 409 Conflict.
19. Após uma queda de conexão, o Agent deve reconectar, enviar heartbeat e consultar as tarefas disponíveis.
20. A API deve verificar as reservas anteriores e recuperar tarefas elegíveis conforme a política de expiração.
21. Tarefas de envio de candidatura cujo resultado seja incerto devem permanecer `unknown`. Nenhuma nova tentativa de envio será permitida sem verificação humana ou evidência suficiente do estado anterior.

## 4. Endpoints

O contrato define seis endpoints:

| Método | Endpoint | Finalidade |
|---|---|---|
| POST | `/v1/agent/pair` | Vincular o Agent à conta |
| POST | `/v1/agent/heartbeat` | Informar disponibilidade |
| POST | `/v1/agent/tasks/claim` | Consultar e obter uma tarefa |
| POST | `/v1/agent/tasks/{id}/events` | Registrar eventos de execução |
| PUT | `/v1/agent/tasks/{id}/result` | Registrar resultado final |
| POST | `/v1/agent/applications/{id}/send-permission` | Solicitar autorização de envio |

Os detalhes de cada endpoint estão documentados em `endpoints.md`.

## 5. Schemas

As estruturas de requisição, resposta e dados compartilhados estão documentadas em `schemas.md`.

## 6. Tratamento de erros

Os erros padronizados, códigos HTTP e respectivos exemplos estão documentados em `erros.md`.

## 7. Limites deste contrato

Este documento trata exclusivamente da comunicação entre o Agent Local e a API.

Não define:
- Implementação interna do robô.
- Interface do portal.
- Banco de dados definitivo.
- Algoritmos de busca de vagas.
- Regras internas de inteligência artificial.

## 8. Estado do documento

**Status:** proposta de contrato para revisão técnica.

**Atenção:** os endpoints e princípios aqui descritos ainda precisam ser validados pelo time Backend e alinhados com o Frontend e as decisões oficiais do produto.

Não considerar este documento como contrato aprovado até a revisão formal.
