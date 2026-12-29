# ADR-0012 — Robô cliente do protocolo e API como fonte de verdade

- **Status:** Aceita com ressalvas
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q4 e invariantes do protocolo robô ↔ API da Issue #13

## Contexto

O robô (`apply_automation/`) ainda mantém estados e configurações em arquivos JSON locais e não conversa com a API. A Issue #13 define um protocolo HTTPS/REST/JSON entre robô e API e determina que a API seja a autoridade sobre fila, estados, configurações e tetos.

## Decisão

### Papéis

1. O robô é **exclusivamente cliente do protocolo** no v1.
2. A API é a fonte de verdade de fila, estados, configurações, capacidades, tetos, pausas e permissões.
3. Na máquina da pessoa ficam somente segredos/credenciais locais, perfis de navegador, PDFs e cache temporário.
4. Os JSONs atuais de estado local saem do fluxo operacional e servem apenas como base de migração/importação inicial.
5. O robô sempre inicia a comunicação; a API não abre conexão para a máquina da pessoa.

### Transporte, versão e erros

6. Comunicação **HTTPS + REST + JSON** na API versionada em `/v1`.
7. Mudanças na v1 são apenas aditivas; campos desconhecidos são ignorados e enums desconhecidos viram estado genérico no robô.
8. O payload de tarefa tem versão própria. Versão incompatível recebe erro estável (`versao_incompativel`/`atualizacao_necessaria` quando aplicável).
9. Erros seguem **RFC 9457** (`application/problem+json`) com extensão `codigo` estável, em português sem acento. O código é o contrato; o texto pode mudar.
10. O contrato HTTP é descrito em OpenAPI 3.1 e validado contra respostas reais dos testes, conforme a [ADR-0025](0025-contratos-http-e-tipos-openapi.md).
11. Identificadores novos usam UUIDv7; tempos em campos novos do protocolo usam RFC 3339 em UTC, preservados os formatos dos contratos existentes conforme a [ADR-0010](0010-nomes-rotas-compatibilidade-e-modelo-v1.md) e o `AD-006`; campos JSON seguem a convenção em português definida nos ADRs existentes.

### Ciclo de tarefas e fila

12. A fila fica no próprio PostgreSQL, com `SELECT ... FOR UPDATE SKIP LOCKED`. Não há Redis/Kafka no v1.
13. O robô reivindica tarefas a cada **20 s** em `POST /v1/robo/tarefas/reivindicar`.
14. O robô envia pulso a cada **30 s** em `POST /v1/robo/pulso`; é considerado online quando o último pulso tem menos de **90 s**.
15. O lease de uma tarefa dura **2 minutos**, renovado pelo pulso.
16. Lease vencido permite recuperar tarefa interrompida antes do ponto de não retorno; isso não equivale a retry após falha reportada. Envio após permissão emitida e e-mail após registro durável da tentativa passam a `desconhecida` e não são reenviados. A tentativa de e-mail deve ser registrada antes da chamada ao Gmail.
17. Os cinco tipos de tarefa são: `buscar_vagas`, `adaptar_curriculo`, `enviar_candidatura`, `contatar_recrutador`, `verificar_envio`.
18. Retry automático existe apenas para `buscar_vagas` e `adaptar_curriculo`, com no máximo **3 tentativas** e espera crescente. Envio e e-mail não têm retry depois do ponto de não retorno.
19. Existem pausa geral e pausa por plataforma, controladas pela API.
20. O relógio do servidor é a autoridade para lease, teto e expiração.

### Pareamento e credenciais

21. O pareamento usa código de **8 caracteres**, válido por **10 minutos**, de uso único, armazenado apenas como hash.
22. A credencial de dispositivo tem **256 bits** (`fa_robo_...`), é exibida uma única vez e armazenada apenas como SHA-256.
23. Uma conta pode ter múltiplos robôs; cada credencial é revogável individualmente e auditada.
24. Os escopos da credencial cobrem reivindicar tarefa, solicitar permissão de envio, enviar pulso/evento, reportar resultado e declarar capacidade/versões/login das plataformas. Operações sobre tarefa ativa exigem a mesma conta, o dispositivo dono e a tentativa corrente; um lease substituído não autoriza alterações na nova tentativa.

### Resultados, eventos e vagas

25. `PUT /v1/robo/tarefas/{id}/resultado` é idempotente via `tentativa_id` + `Idempotency-Key`; resultado terminal conflitante devolve `409`.
26. `POST /v1/robo/tarefas/{id}/eventos` é append-only, com número de sequência por tarefa; repetição da mesma sequência é ignorada.
27. Vagas são upsertadas por `(conta, fonte, id_externo)` e URL canônica. Impressão digital é apenas alerta de possível duplicata, nunca fusão automática.

### Permissão de envio

28. `POST /v1/robo/candidaturas/{id}/permissao-envio` recebe `Idempotency-Key` derivada da candidatura e emite token de **uso único**, com hash no servidor, validade de **5 minutos**, verificação transacional de duplicidade, estado da conta/plataforma e reserva de teto. Repetição para a mesma tentativa não emite novo token nem reserva de novo; se a resposta se perder e o token não estiver disponível, o robô não clica. O OpenAPI deve definir a resposta de repetição e o caminho de reconciliação antes da implementação.
29. Estado `desconhecida` mantém a reserva e bloqueia reenvio, conforme a [ADR-0013](0013-ciclo-de-vida-da-candidatura-e-envio-desconhecido.md).
30. Tetos são configurados pela pessoa; padrões sugeridos: 20 candidaturas/dia no total, 10 no LinkedIn, 10 na Gupy, 10 por fonte ATS e 10 e-mails por dia. O dia vira no fuso da conta (padrão `America/Sao_Paulo`); o consumo deriva das reservas e dos contatos, sem contador independente.

## Consequências

- O cliente do robô precisa implementar pareamento, pulso, reivindicação, eventos, resultado, permissão e relato de capacidades, sem decidir fila/tetos localmente.
- O backend precisa implementar fila transacional, lease, eventos append-only, idempotência, auditoria de dispositivos e relógio do servidor.
- Testes de integração devem cobrir concorrência de dois robôs, renovação/perda de lease, duplicidade de resultado/evento, pausas, tetos e conflito terminal.

## Ressalvas

- Os payloads JSON exatos de cada tipo de tarefa e as rotas de pareamento/dispositivos ainda serão fechados no OpenAPI antes dos cards de cliente, conforme [ADR-0025](0025-contratos-http-e-tipos-openapi.md).
- Este ADR não implementa endpoints, fila ou migrações nesta etapa.
