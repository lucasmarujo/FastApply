# Endpoints — Agent Local → API FastApply

## 1. Convenções gerais

- Protocolo: HTTPS em produção.
- Formato de dados: JSON.
- Codificação: UTF-8.
- Prefixo das rotas: `/v1`.
- O Agent inicia todas as requisições.
- A autenticação utiliza a credencial individual do Agent após o pareamento.

### Autenticação e propriedade

- Todas as rotas protegidas devem identificar o Agent pela credencial autenticada.
- A API determina o proprietário pela identidade vinculada à credencial.
- O Agent não pode enviar `user_id` para definir propriedade ou autorização.
- A API deve verificar se cada recurso solicitado pertence ao proprietário autenticado.
- A rota de pareamento utiliza o código temporário para identificar a conta previamente associada pelo portal.

Os nomes dos campos e formatos abaixo representam a proposta inicial e precisam ser validados pelo time.

---

## 2. POST /v1/agent/pair

### Objetivo

Vincular um Agent Local a uma conta do FastApply.

### Fluxo

1. A pessoa solicita o pareamento pelo portal.
2. O portal disponibiliza um código temporário.
3. O Agent envia o código para a API.
4. A API valida o código e retorna uma credencial individual do Agent.

### Requisição

```json
{
  "pairing_code": "CODIGO_TEMPORARIO",
  "agent_name": "Meu computador"
}
```

### Resposta — sucesso (200)

```json
{
  "agent_id": "agent_123",
  "agent_token": "CREDENCIAL_DO_AGENT",
  "token_type": "Bearer"
}
```

### Regras

- O código deve ter validade limitada.
- O código deve ser de uso único.
- A credencial deve pertencer ao Agent vinculado.
- O token deve ser armazenado com segurança no computador.
- A identidade do proprietário deve ser obtida da associação criada pelo portal.
- O Agent não pode informar um `user_id` para escolher a conta à qual será vinculado.

---

## 3. POST /v1/agent/heartbeat

### Objetivo

Informar à API que o Agent está ativo.

### Frequência proposta

A cada 30 segundos.

### Requisição

```json
{
  "status": "online",
  "agent_version": "1.0.0"
}
```

### Resposta — sucesso (200)

```json
{
  "received": true,
  "server_time": "2026-12-14T13:00:00Z"
}
```

### Regras

- O Agent deve utilizar sua credencial.
- A API atualiza o último contato registrado.
- A ausência de heartbeat pode indicar desconexão.
- O heartbeat não executa tarefas.
- Após uma queda de conexão, o Agent deve reconectar e enviar um novo heartbeat.
- Depois da reconexão, o Agent deve consultar as tarefas disponíveis.
- A API deve verificar as reservas anteriores antes de disponibilizar novas tarefas.

---

## 4. POST /v1/agent/tasks/claim

### Objetivo

Consultar a API e obter uma tarefa disponível para execução.

### Requisição

```json
{
  "supported_tasks": [
    "search_jobs",
    "tailor_resume",
    "submit_application",
    "contact_recruiter",
    "verify_submission"
  ]
}
```

### Resposta — tarefa disponível (200)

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

### Resposta — nenhuma tarefa disponível (200)

```json
{
  "task": null
}
```

### Regras

- O Agent recebe somente tarefas autorizadas para sua conta.
- Uma tarefa não pode ser atribuída simultaneamente a dois Agents.
- A API controla a disponibilidade e a atribuição das tarefas.
- O Agent só deve executar tipos de tarefa que suporta.
- A atribuição da tarefa deve ser atômica.
- Uma tarefa reservada não pode ser entregue simultaneamente a outro Agent.
- A reserva deve possuir uma política de expiração.
- Após a expiração, a API deve avaliar se a tarefa pode retornar à fila.
- Tarefas de envio com resultado desconhecido não podem ser redistribuídas para novo envio automático.
- A recuperação de tarefas deve considerar o estado da execução anterior.
- A expiração da reserva não significa autorização automática para repetir uma operação.

---

## 5. POST /v1/agent/tasks/{id}/events

### Objetivo

Enviar atualizações sobre a execução de uma tarefa.

### Requisição

```json
{
  "event": "execution_progress",
  "data": {
    "message": "Etapa de execução iniciada"
  }
}
```

### Exemplos de eventos

- `execution_started`
- `execution_progress`
- `captcha_required`
- `human_input_required`
- `execution_paused`

### Resposta — sucesso (200)

```json
{
  "received": true
}
```

### Regras

- O ID da tarefa deve pertencer ao Agent autenticado.
- Os eventos devem representar fatos reais da execução.
- Informações sensíveis não devem ser enviadas nos eventos.
- Eventos não substituem o registro do resultado final.
- A API deve verificar a propriedade da tarefa antes de aceitar eventos.

---

## 6. PUT /v1/agent/tasks/{id}/result

### Objetivo

Registrar o resultado final de uma tarefa.

### Requisição

```json
{
  "status": "completed",
  "result": {
    "message": "Tarefa concluída"
  },
  "idempotency_key": "task_123_result_v1"
}
```

### Exemplo de resposta — sucesso (200)

```json
{
  "task_id": "task_123",
  "received": true,
  "status": "completed"
}
```

### Regras gerais

- O resultado deve ser associado à tarefa correspondente.
- O envio deve ser idempotente.
- Repetições da mesma operação não podem duplicar efeitos.
- Resultados conflitantes devem ser rejeitados ou tratados conforme regra definida pela API.
- Uma tarefa interrompida durante o envio de candidatura pode resultar em estado `unknown`.

### Regras de idempotência

- A API deve armazenar o resultado da primeira execução de cada chave de idempotência.
- Repetições com a mesma chave e os mesmos dados devem retornar o resultado anterior.
- A mesma chave utilizada com dados diferentes deve retornar HTTP 409 Conflict.
- A repetição de uma requisição não pode duplicar efeitos.

### Tratamento de resultado desconhecido

Se houver interrupção durante ou após uma tentativa de envio de candidatura e não for possível confirmar o resultado:

1. O estado deve ser registrado como `unknown`.
2. O Agent não deve repetir automaticamente o envio.
3. Deve ser realizada uma verificação humana ou baseada em evidências.
4. Uma nova tentativa somente poderá ocorrer após a confirmação do estado anterior.

---

## 7. POST /v1/agent/applications/{id}/send-permission

### Objetivo

Solicitar autorização da API antes do envio final de uma candidatura.

### Requisição

```json
{
  "task_id": "task_123",
  "idempotency_key": "application_123_send_v1"
}
```

### Resposta — autorização concedida (200)

```json
{
  "authorized": true,
  "permission_id": "permission_123",
  "expires_at": "2026-12-14T13:02:00Z"
}
```

### Resposta — autorização negada (200)

```json
{
  "authorized": false,
  "reason": "daily_limit_reached"
}
```

### Regras gerais

- O Agent deve solicitar autorização antes do clique final de envio.
- A API verifica se a candidatura já foi enviada.
- A API verifica o limite diário aplicável.
- A autorização deve estar vinculada à candidatura e à tarefa.
- Sem autorização, o Agent não pode concluir o envio.
- Uma autorização não deve permitir envios duplicados.

### Regras adicionais de autorização

- A autorização deve estar vinculada à candidatura, à tarefa e ao Agent autenticado.
- A autorização deve possuir prazo de validade.
- Cada autorização pode ser consumida uma única vez.
- Uma autorização expirada não pode ser utilizada.
- A API deve registrar o consumo da autorização para impedir reutilização.
- Uma nova autorização exige nova verificação de duplicidade e limite diário.
- O Agent não pode utilizar autorização emitida para outra candidatura, tarefa ou Agent.
- A autorização não substitui a verificação do estado real do envio.
- Se houver falha de comunicação durante a solicitação, o Agent não deve presumir que a autorização foi negada. Deve consultar o estado da operação antes de prosseguir, sem repetir o envio da candidatura.

---

## 8. Pontos pendentes de validação

1. Tempo de validade do código de pareamento.
2. Tempo de validade e renovação do token.
3. Política de expiração do heartbeat.
4. Tempo de bloqueio de uma tarefa atribuída.
5. Estrutura definitiva dos tipos de eventos.
6. Estados permitidos para tarefas e candidaturas.
7. Política de idempotência e retenção das chaves.
8. Validade e consumo da autorização de envio.
9. Política de retries e recuperação após falhas de rede.
10. Códigos HTTP definitivos para cada situação.
11. Mecanismo de associação entre o código de pareamento e a conta autenticada no portal.
12. Política de recuperação de tarefas após expiração de reserva.
13. Comportamento de uma autorização quando ocorre falha de comunicação durante o envio.
