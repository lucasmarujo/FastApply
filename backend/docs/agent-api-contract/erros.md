# Tratamento de Erros — Agent Local → API FastApply

## 1. Objetivo

Padronizar as respostas de erro entre o Agent Local e a API FastApply.

Todas as respostas de erro devem utilizar JSON e seguir uma estrutura única.

Os códigos HTTP e identificadores apresentados representam uma proposta inicial e precisam de validação do Backend.

---

## 2. Formato padrão

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "A requisição contém dados inválidos.",
    "details": []
  }
}
```

| Campo | Tipo | Descrição |
|---|---|---|
| `error` | object | Objeto principal do erro. |
| `code` | string | Código identificador do erro. |
| `message` | string | Descrição legível do erro. |
| `details` | array | Detalhes adicionais, quando necessários. |

---

## 3. Códigos HTTP

| HTTP | Significado | Quando utilizar |
|---|---|---|
| 400 | Bad Request | Requisição inválida ou malformada. |
| 401 | Unauthorized | Credencial ausente, inválida ou expirada. |
| 403 | Forbidden | Agent autenticado sem permissão para a operação. |
| 404 | Not Found | Recurso inexistente ou não disponível para o solicitante. |
| 409 | Conflict | Conflito de estado, idempotência ou operação duplicada. |
| 422 | Unprocessable Entity | Dados semanticamente inválidos. |
| 429 | Too Many Requests | Limite de requisições excedido. |
| 500 | Internal Server Error | Erro interno da API. |
| 503 | Service Unavailable | Serviço temporariamente indisponível. |

Os códigos são uma proposta inicial e precisam de validação do Backend.

---

## 4. Exemplos de erros

### 4.1 Requisição inválida

HTTP 400

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "A requisição contém dados inválidos.",
    "details": [
      {
        "field": "pairing_code",
        "reason": "required"
      }
    ]
  }
}
```

### 4.2 Agent não autenticado

HTTP 401

```json
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Credencial ausente, inválida ou expirada.",
    "details": []
  }
}
```

O Agent não deve continuar enviando requisições protegidas com uma credencial inválida.

### 4.3 Acesso não autorizado

HTTP 403

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "O Agent não possui permissão para executar esta operação.",
    "details": []
  }
}
```

A API deve verificar a identidade associada à credencial e a propriedade do recurso solicitado.

O Agent não pode definir a propriedade de um recurso enviando um `user_id`.

### 4.4 Recurso inexistente ou não disponível

HTTP 404

```json
{
  "error": {
    "code": "RESOURCE_NOT_FOUND",
    "message": "O recurso solicitado não foi encontrado.",
    "details": []
  }
}
```

A API não deve revelar informações sobre recursos pertencentes a outros proprietários.

### 4.5 Operação duplicada ou conflitante

HTTP 409

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "A operação não pode ser concluída devido a um conflito.",
    "details": []
  }
}
```

Exemplos de situações:

- Mesma chave de idempotência utilizada com dados diferentes.
- Tentativa de utilizar uma autorização já consumida.
- Tentativa de executar uma tarefa reservada por outro Agent.
- Tentativa de realizar uma operação incompatível com o estado atual do recurso.

**Regra de idempotência:**

- Mesma chave e mesmos dados: retornar o resultado anterior.
- Mesma chave e dados diferentes: retornar HTTP 409 Conflict.
- A repetição de uma requisição não pode duplicar efeitos.

### 4.6 Dados semanticamente inválidos

HTTP 422

```json
{
  "error": {
    "code": "UNPROCESSABLE_ENTITY",
    "message": "Os dados enviados não permitem executar a operação.",
    "details": []
  }
}
```

Exemplo: tentativa de solicitar autorização para uma candidatura que não está em um estado permitido.

A utilização de HTTP 422 em vez de HTTP 400 precisa ser validada pelo Backend.

### 4.7 Limite excedido

HTTP 429

```json
{
  "error": {
    "code": "RATE_LIMIT_EXCEEDED",
    "message": "O limite de requisições foi excedido.",
    "details": []
  }
}
```

A API poderá informar o tempo de espera por meio do cabeçalho `Retry-After`, conforme política a ser definida.

### 4.8 Erro interno

HTTP 500

```json
{
  "error": {
    "code": "INTERNAL_ERROR",
    "message": "Ocorreu um erro interno.",
    "details": []
  }
}
```

### 4.9 Serviço indisponível

HTTP 503

```json
{
  "error": {
    "code": "SERVICE_UNAVAILABLE",
    "message": "O serviço está temporariamente indisponível.",
    "details": []
  }
}
```

O Agent deve aguardar a disponibilidade do serviço antes de retomar as operações.

---

## 5. Regras específicas do contrato

### 5.1 Pareamento

O pareamento pode falhar quando:

- O código não existe.
- O código expirou.
- O código já foi utilizado.
- O código não pode ser associado ao Agent solicitado.

A API deve impedir a reutilização de códigos de pareamento.

### 5.2 Reserva de tarefas

A API deve impedir que dois Agents obtenham simultaneamente a mesma tarefa reservada.

A expiração da reserva permite que a API avalie a recuperação da tarefa, mas não autoriza automaticamente a repetição de operações anteriores.

Se o estado da execução anterior for desconhecido, a API não deve redistribuir a tarefa para um novo envio automático.

### 5.3 Autorização de envio

A API deve impedir:

- Utilização de autorização expirada.
- Reutilização de autorização já consumida.
- Utilização de autorização vinculada a outra candidatura.
- Utilização de autorização vinculada a outra tarefa.
- Utilização de autorização vinculada a outro Agent.

Uma nova solicitação exige nova verificação de duplicidade e limite diário.

### 5.4 Idempotência

As operações críticas devem utilizar uma chave de idempotência.

A API deve garantir que:

1. A primeira execução válida seja registrada.
2. Repetições com os mesmos dados retornem o resultado anterior.
3. Reutilização da chave com dados diferentes resulte em HTTP 409.
4. A repetição não provoque efeitos duplicados.

---

## 6. Regras de segurança

1. Nunca retornar senhas, tokens ou cookies nas respostas.
2. Não revelar informações internas do servidor.
3. Não expor dados de outros usuários ou Agents.
4. Não incluir credenciais em mensagens de erro.
5. Registrar detalhes técnicos somente em logs protegidos.
6. Não confiar em identificadores enviados pelo Agent sem verificar sua autorização.
7. Não permitir que o Agent defina a propriedade de recursos por meio de `user_id`.
8. Evitar mensagens que revelem a existência de recursos pertencentes a outros usuários.

---

## 7. Comportamento do Agent diante de erros

| Situação | Comportamento esperado |
|---|---|
| HTTP 400 | Corrigir a requisição antes de tentar novamente. |
| HTTP 401 | Interromper chamadas protegidas e tratar a autenticação. |
| HTTP 403 | Interromper a operação. |
| HTTP 404 | Encerrar a operação referente ao recurso. |
| HTTP 409 | Consultar o estado antes de qualquer nova tentativa. |
| HTTP 422 | Corrigir os dados ou solicitar intervenção humana. |
| HTTP 429 | Respeitar o tempo de espera indicado pela API, quando disponível. |
| HTTP 500 | Aplicar política controlada de nova tentativa, sem duplicar efeitos. |
| HTTP 503 | Aguardar a disponibilidade do serviço. |

**Atenção:** uma falha de comunicação não significa necessariamente que a operação deixou de ser executada.

O Agent deve considerar a possibilidade de a API ter processado a requisição antes da interrupção da conexão.

---

## 8. Regra especial: candidatura com estado desconhecido

Se ocorrer uma falha durante ou imediatamente após a tentativa de envio de uma candidatura e não for possível confirmar o resultado:

- Registrar o estado como `unknown`.
- Não repetir automaticamente o envio.
- Não considerar a candidatura enviada sem evidência.
- Solicitar verificação humana ou baseada em evidências.
- Somente permitir uma nova tentativa após a confirmação do estado anterior.

A expiração de uma reserva ou autorização não altera essa regra.

---

## 9. Pontos pendentes

1. Validar os códigos HTTP com o Backend.
2. Definir o uso de `Retry-After` nas respostas 429 e 503.
3. Definir política de tentativas e intervalos de espera.
4. Definir se os erros de validação utilizarão 400 ou 422.
5. Definir identificador de rastreamento das requisições (`request_id`).
6. Definir política de expiração e revogação de credenciais.
7. Definir códigos específicos para autorização expirada e já consumida.
8. Definir tratamento de conflitos de reserva e recuperação de tarefas.
9. Definir retenção e persistência das chaves de idempotência.
10. Definir comportamento de recuperação quando a conexão cair durante o envio de candidatura.
11. Definir se erros de negócio serão diferenciados dos erros técnicos.
12. Validar a estrutura definitiva de `details`.
