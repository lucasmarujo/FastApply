# Schemas — Agent Local → API FastApply

## 1. Objetivo

Este documento define as estruturas de dados utilizadas na comunicação entre o Agent Local e a API FastApply.

Os nomes dos campos, formatos e exemplos representam uma proposta inicial. Eles precisam ser validados pelo time antes da implementação definitiva.

---

## 2. Identificação do Agent

Representa a identificação de um Agent registrado na API.

| Campo | Tipo | Descrição |
|---|---|---|
| `agent_id` | string | Identificador único do Agent. |
| `agent_name` | string | Nome atribuído ao Agent. |
| `agent_version` | string | Versão instalada do Agent. |
| `status` | string | Estado de conexão do Agent. |

Exemplo:

```json
{
  "agent_id": "agent_123",
  "agent_name": "Meu computador",
  "agent_version": "1.0.0",
  "status": "online"
}
```

---

## 3. Credencial do Agent

Estrutura retornada após o pareamento bem-sucedido.

| Campo | Tipo | Descrição |
|---|---|---|
| `agent_id` | string | Identificador do Agent. |
| `agent_token` | string | Credencial individual de autenticação. |
| `token_type` | string | Tipo de autenticação utilizado. |

Exemplo:

```json
{
  "agent_id": "agent_123",
  "agent_token": "CREDENCIAL_DO_AGENT",
  "token_type": "Bearer"
}
```

Regras:

- A credencial pertence ao Agent vinculado à conta pelo portal.
- O Agent deve armazenar a credencial com segurança no computador.
- A API identifica o proprietário pela identidade associada à credencial autenticada.
- O Agent não deve enviar `user_id` para definir propriedade ou autorização.

---

## 4. Heartbeat

Estrutura utilizada para informar que o Agent está ativo.

### Requisição

| Campo | Tipo | Descrição |
|---|---|---|
| `status` | string | Estado informado pelo Agent. |
| `agent_version` | string | Versão instalada do Agent. |

Exemplo:

```json
{
  "status": "online",
  "agent_version": "1.0.0"
}
```

### Resposta

| Campo | Tipo | Descrição |
|---|---|---|
| `received` | boolean | Indica se o heartbeat foi recebido. |
| `server_time` | string | Data e hora registradas pelo servidor. |

Exemplo:

```json
{
  "received": true,
  "server_time": "2026-12-14T13:00:00Z"
}
```

---

## 5. Tarefa

Representa uma tarefa disponibilizada pela API para execução pelo Agent.

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | string | Identificador único da tarefa. |
| `type` | string | Tipo de operação solicitada. |
| `payload` | object | Dados necessários para executar a tarefa. |
| `reservation` | object | Dados da reserva da tarefa. Proposta a validar. |

### Tipos de tarefa propostos

- `search_jobs`
- `tailor_resume`
- `submit_application`
- `contact_recruiter`
- `verify_submission`

### Reserva da tarefa

Estrutura proposta:

| Campo | Tipo | Descrição |
|---|---|---|
| `reservation_id` | string | Identificador da reserva. |
| `expires_at` | string | Data e hora de expiração da reserva. |

Exemplo de resposta do claim:

```json
{
  "task": {
    "id": "task_123",
    "type": "search_jobs",
    "payload": {},
    "reservation": {
      "reservation_id": "reservation_123",
      "expires_at": "2026-12-14T13:05:00Z"
    }
  }
}
```

Quando não houver tarefa disponível:

```json
{
  "task": null
}
```

Regras:

- Uma tarefa deve possuir apenas uma reserva ativa por vez.
- A API controla a atribuição e a expiração da reserva.
- O Agent não pode executar tarefas que não estejam atribuídas a ele.
- A expiração da reserva não autoriza automaticamente a repetição de uma operação.
- Tarefas de envio com resultado desconhecido não devem retornar à fila para novo envio automático.

**Observação:** `reservation_id` e `expires_at` são campos propostos. A estrutura definitiva da reserva ainda precisa ser validada.

---

## 6. Evento de execução

Representa uma atualização enviada pelo Agent durante a execução de uma tarefa.

| Campo | Tipo | Descrição |
|---|---|---|
| `event` | string | Nome do evento ocorrido. |
| `data` | object | Informações relacionadas ao evento. |

### Eventos propostos

- `execution_started`
- `execution_progress`
- `captcha_required`
- `human_input_required`
- `execution_paused`

Exemplo:

```json
{
  "event": "execution_progress",
  "data": {
    "message": "Etapa de execução iniciada"
  }
}
```

Regras:

- Os eventos devem representar fatos reais da execução.
- Informações sensíveis não devem ser enviadas.
- Eventos não substituem o resultado final da tarefa.
- A API deve verificar se a tarefa pertence ao Agent autenticado.

---

## 7. Resultado da tarefa

Representa o resultado final de uma execução.

| Campo | Tipo | Descrição |
|---|---|---|
| `status` | string | Estado final informado para a tarefa. |
| `result` | object | Dados do resultado. |
| `idempotency_key` | string | Chave utilizada para identificar a operação. |

Exemplo:

```json
{
  "status": "completed",
  "result": {
    "message": "Tarefa concluída"
  },
  "idempotency_key": "task_123_result_v1"
}
```

### Regras de idempotência

- Operações críticas devem utilizar `idempotency_key`.
- A API deve armazenar o resultado da primeira execução de cada chave.
- A mesma chave com os mesmos dados deve retornar o resultado anterior.
- A mesma chave com dados diferentes deve resultar em HTTP `409 Conflict`.
- Repetições não podem duplicar efeitos.

### Resultado desconhecido

O estado `unknown` representa uma situação em que não foi possível confirmar se uma operação foi concluída.

Exemplo:

```json
{
  "status": "unknown",
  "result": {
    "message": "Não foi possível confirmar o envio"
  },
  "idempotency_key": "task_123_result_v1"
}
```

Regras:

- O Agent não deve repetir automaticamente um envio com resultado desconhecido.
- Deve ocorrer uma verificação humana ou baseada em evidências.
- Uma nova tentativa depende da confirmação do estado anterior.

---

## 8. Autorização de envio

Representa a solicitação de autorização antes do envio final de uma candidatura.

### Requisição

| Campo | Tipo | Descrição |
|---|---|---|
| `task_id` | string | Identificador da tarefa relacionada ao envio. |
| `idempotency_key` | string | Chave de identificação da solicitação. |

Exemplo:

```json
{
  "task_id": "task_123",
  "idempotency_key": "application_123_send_v1"
}
```

### Resposta — autorização concedida

| Campo | Tipo | Descrição |
|---|---|---|
| `authorized` | boolean | Indica se o envio foi autorizado. |
| `permission_id` | string | Identificador da autorização. |
| `expires_at` | string | Data e hora de expiração da autorização. |

Exemplo:

```json
{
  "authorized": true,
  "permission_id": "permission_123",
  "expires_at": "2026-12-14T13:02:00Z"
}
```

### Resposta — autorização negada

```json
{
  "authorized": false,
  "reason": "daily_limit_reached"
}
```

### Regras

- A autorização deve estar vinculada à candidatura, à tarefa e ao Agent autenticado.
- A autorização deve possuir prazo de validade.
- Cada autorização pode ser consumida uma única vez.
- Uma autorização expirada não pode ser utilizada.
- A API deve registrar o consumo da autorização.
- Uma nova solicitação exige nova verificação de duplicidade e limite diário.
- O Agent não pode utilizar uma autorização emitida para outra candidatura, tarefa ou Agent.
- A autorização não substitui a verificação do resultado real do envio.

**Observação:** `expires_at` é uma proposta para representar a validade da autorização. O formato definitivo e a duração ainda precisam ser validados.

---

## 9. Estados e situações especiais

Estados e eventos identificados até o momento:

| Identificador | Significado |
|---|---|
| `online` | Agent ativo. |
| `completed` | Tarefa concluída. |
| `unknown` | Resultado não confirmado. |
| `captcha_required` | CAPTCHA exige intervenção humana. |
| `human_input_required` | É necessária uma informação ou ação humana. |
| `execution_paused` | Execução temporariamente pausada. |

A lista definitiva de estados permitidos ainda precisa ser definida.

---

## 10. Dados que não devem ser enviados à API

As seguintes informações devem permanecer no computador da pessoa:

- Senhas de contas externas.
- Cookies de autenticação.
- Tokens de sessão do LinkedIn, Gupy ou outras plataformas.
- Segredos armazenados no sistema operacional.
- Dados sensíveis desnecessários à execução da tarefa.

O Agent deve evitar incluir essas informações em eventos, resultados, logs ou mensagens de erro.

---

## 11. Pontos pendentes de validação

1. Campos obrigatórios e opcionais de cada estrutura.
2. Enums definitivos para tipos de tarefa, eventos e estados.
3. Estrutura definitiva do `payload` de cada tipo de tarefa.
4. Estrutura e identificação da reserva de tarefas.
5. Formato e duração de `expires_at` da reserva.
6. Estrutura definitiva da autorização de envio.
7. Formato e duração de `expires_at` da autorização.
8. Regras de consumo e expiração das autorizações.
9. Formato padrão de datas e horários.
10. Identificadores e convenções de nomenclatura.
11. Limites de tamanho dos objetos e campos.
12. Política de retenção das chaves de idempotência.
13. Estados e transições permitidos para tarefas e candidaturas.
14. Política de versionamento dos schemas.
