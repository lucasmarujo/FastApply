# Sincronizar entrevistas com uma agenda do FastApply no Google Calendar (#35)

**Approved**: 2026-12-17 - user: "aprovado, pode começar pela entrega 1"
**Settled mid-build:** after the review, `sincronizadaEm` with refused events - user: "Em relação ao sincronizada em, segue o que o critério 25 falou." It stays put while an event Google refused is not resolved (25). The user also asked for the review notes judged worth fixing: "Sim, faça todas as correções. Em situações que você identificou que precisam."
**Review:** sent at 1dc2ae0
**Fix pass:** done - the sync renews the lease right before every call to Google (it renewed only once per interview, so a read followed by a change let the change start after a pause, a disconnect or the stop signal); the reviewer's probe became TestNoCallStartsAfterAPauseADisconnectOrAStop. The notes are left as they are
**Break the plan:** round 1 - critical: 2, high: 6. Critical: (1) trocar da conta Google A para a B e voltar criava uma segunda agenda em A, com eventos em dobro: a API agora guarda todas as agendas que criou e procura nelas antes de criar outra (door 1, 30). (2) mudar um evento que a pessoa apagou podia dar certo sem ele voltar: a API agora lê o evento antes de mudar, e um apagado ganha id novo (door 2, 12, 16). High: (3) depois de uma queda longa, uma mudança esperava até 1 hora: cada mudança agora tenta na hora (11), e o limite da espera virou pergunta (21). (4) subir com a chave errada desconectava as pessoas para sempre: a credencial diz qual chave a cifrou, e a chave certa traz tudo de volta (door 3, 20). (5) trocar de conta durante um envio podia deixar uma entrevista de fora: o vínculo é por agenda, e só quem ainda tem a reserva grava o resultado (door 1, door 2, 30). (6) perder a resposta ao criar a agenda deixa uma agenda vazia sobrando, e não há como evitar: virou limite declarado (19). (7) evento transformado em dia inteiro não podia ser remarcado: a API troca o evento inteiro em vez de só alguns campos (16). (8) evento movido para outra agenda fica fora do alcance: limite declarado em `Out of scope`

## Problem

A pessoa marca a entrevista no FastApply, e nada a lembra dela na hora. O cartão Google do portal só finge: mostra "Conectada" e "sincronizada às 14:32 (simulação)", mas nenhum evento chega ao celular. A evidência é a #35: "O cartão Google do portal hoje simula conexão e sincronização. A pessoa precisa receber lembretes das entrevistas reais".

Com esta entrega, a API conecta a conta Google da pessoa, cria nela uma agenda só do FastApply e mantém ali as entrevistas futuras, com lembrete. A pessoa não expõe os outros compromissos. Ligar o cartão do portal a isso é a #38.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| A mesma entrevista virar dois eventos, mesmo com duas sincronizações ao mesmo tempo | O id do evento é calculado a partir do id da entrevista; um vínculo por entrevista em cada agenda (door 2); as agendas já criadas são reusadas, e uma reserva por conta deixa só uma sincronização rodar (door 1) | 5, 18, 19, 30 |
| Uma pessoa ver ou usar a conexão de outra | Toda rota e consulta parte da conta da sessão; a conexão tem a conta como chave (door 1); a credencial é cifrada junto com o id da conta (door 3) | 8, 9 |
| As entrevistas de uma pessoa irem para a conta Google de outra | O retorno do Google só vale no navegador e na conta do FastApply que começaram a conexão | 7 |
| O FastApply mexer em um evento que não criou | A permissão é só `calendar.app.created`; a API só escreve em ids que ela calculou, dentro da agenda que ela criou | 2, 10 |
| Uma falha do Google impedir de marcar, remarcar ou cancelar | Marcar uma entrevista só grava no banco; quem fala com o Google é a tarefa em segundo plano (door 4) | 17 |
| Credencial, título ou empresa nos logs, ou a credencial no navegador | Os erros do cliente Google levam só operação, status e motivo, sem endereço nem corpo; nenhuma resposta tem campo de credencial | 6, 9 |
| Um colega com acesso à agenda da pessoa ler os detalhes da entrevista | Todo evento sai com `visibility: private` | 4 |
| Algo ser enviado com o envio desligado ou a conta desconectada | Antes de cada chamada, a sincronização renova a reserva, e a renovação falha se a conexão mudou (door 1) | 26, 29 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `calendar.app.created` permite criar agenda, e ler, criar, mudar e apagar eventos nela. Não permite listar as agendas da pessoa | doc | https://developers.google.com/workspace/calendar/api/auth : "Make secondary Google calendars, and see, create, change, and delete events on them"; aceito em `calendars.insert`, `calendars.get` e `events.insert`, `patch` e `delete`, e fora de `calendarList.list` |
| O id do evento pode vir de nós: de 5 a 1024 caracteres, `a`-`v` e `0`-`9`, único por agenda. Um id repetido responde 409 | doc | https://developers.google.com/workspace/calendar/api/v3/reference/events/insert e https://developers.google.com/workspace/calendar/api/guides/errors . O Google avisa que "cannot guarantee that ID collisions will be detected at event creation time", então depois de um resultado incerto a API lê o evento antes de criar (19) |
| Ler o evento e depois trocá-lo inteiro com `events.update` é o caminho que o Google recomenda no lugar de `patch` | doc | https://developers.google.com/workspace/calendar/api/v3/reference/events/patch : "each patch request consumes three quota units; prefer using a get followed by an update". Trocar inteiro também desfaz dia inteiro e repetição, que `patch` deixaria para trás |
| Ler um evento apagado devolve `status: cancelled` por um tempo, e depois ele some | doc | https://developers.google.com/workspace/calendar/api/v3/reference/events : "The get method always returns them" e "will eventually disappear". A API lê antes de mudar; `cancelled`, 404, 410 ou um 403 só daquele evento levam a um id novo, com a geração no fim (door 2), sem tentar restaurar |
| Mover um evento para outra agenda deixa no lugar um evento `cancelled`, e o movido fica fora da permissão | doc | https://developers.google.com/workspace/calendar/api/v3/reference/events , sobre `cancelled`. Para a API, é igual a um evento apagado: limite declarado em `Out of scope` |
| `calendars.insert` não aceita id nosso, e a permissão não deixa listar agendas, então uma resposta perdida não pode ser recuperada | doc | https://developers.google.com/workspace/calendar/api/v3/reference/calendars/insert : só `summary` é obrigatório, e não há id no pedido. O resultado possível é uma agenda vazia sobrando (19) |
| Apagar um evento já apagado responde 410, e não é preciso fazer mais nada | doc | https://developers.google.com/workspace/calendar/api/guides/errors : "For already deleted events, no further action is necessary" |
| Agenda que não existe, ou que a conta não acessa, responde 404 | doc | https://developers.google.com/workspace/calendar/api/guides/errors . Um 404 em um evento só vira "agenda apagada" depois que `calendars.get` também responde 404. Com a credencial de outra conta, a agenda também aparece como inexistente, e é assim que a API percebe a troca de conta (30) |
| Até 5 lembretes por evento, de 0 a 40320 minutos, por `popup` ou `email`. Valem só para a conta conectada | doc | https://developers.google.com/workspace/calendar/api/v3/reference/events |
| Evento sem convidado e com `sendUpdates=none` não manda e-mail | doc | https://developers.google.com/workspace/calendar/api/v3/reference/events/insert : "none" não envia notificação, e os avisos são para convidados, que este evento não tem |
| `visibility: private` esconde os detalhes de quem só enxerga a agenda | doc | https://developers.google.com/workspace/calendar/api/v3/reference/events : "The event is private and only event attendees may view event details" |
| Limite de 600 unidades por minuto por pessoa e 10.000 por projeto. Escrever rápido demais em uma agenda também é limitado. Responde 403 ou 429, e a resposta certa é esperar cada vez mais | doc | https://developers.google.com/workspace/calendar/api/guides/quota e https://developers.google.com/workspace/calendar/api/guides/errors |
| `access_type=offline` com `prompt=consent` devolve uma credencial de longa duração; `select_account` deixa escolher a conta; `scope` na resposta diz o que a pessoa aceitou | doc | https://developers.google.com/identity/protocols/oauth2/web-server |
| `invalid_grant` significa acesso removido ou vencido, e só a pessoa resolve | doc | https://developers.google.com/identity/protocols/oauth2/web-server |
| Com o aplicativo em modo "Testing", a credencial vence em 7 dias. Também vence com 6 meses sem uso | doc | https://developers.google.com/identity/protocols/oauth2 . Os dois casos caem em `reconectar` (20), e o README avisa (34) |

## Shape

Reaproveita a sessão, a proteção contra outros sites, o formato de erro, a leitura do corpo, as migrações e o jeito do Discord de mentira. As regras que mudam o resultado (o que enviar, com qual lembrete, quando parar e quando tentar de novo) ficam em `internal/calendar` e no SQL dele, testadas com `go test` contra um PostgreSQL de verdade e um Google de mentira que responde por HTTP.

1. Pessoa abre `/v1/google-calendar/connect` -> `internal/auth` (exists) acha a sessão -> `internal/calendar` (new) grava o cookie da tentativa e manda para o Google
2. Volta do Google -> `internal/calendar` (new) confere tentativa e conta, e pede a `internal/google` (new) para trocar o código pela credencial
3. `internal/calendar` (new) cifra a credencial e persiste `google_connection` (door 1, door 3)
4. Marcar, remarcar ou cancelar -> `internal/interview` (exists) grava a entrevista e, na mesma transação, soma uma mudança em `google_connection` (door 4)
5. Tarefa em segundo plano em `internal/calendar` (new) - acorda com a mudança ou a cada 5 s, reserva a conta e calcula o que falta enviar, até 50 entrevistas por vez
6. `internal/google` (new) - acha ou cria a agenda, lê o evento e depois o cria, troca ou apaga, fora de qualquer transação
7. `internal/calendar` (new) - persiste em `google_event` (door 2) o que foi confirmado, só se ainda tem a reserva da conta
8. out: `GET /v1/google-calendar` mostra o estado, a última sincronização e quantas faltam

```mermaid
flowchart TD
    P[Portal] -->|1. conectar| S[internal/auth]
    S -->|1. conta da sessão| C[internal/calendar]
    C -->|1. autorização| G[Google]
    G -->|2. volta com código| C
    C -->|3. credencial cifrada| B[(PostgreSQL)]
    P -->|4. marcar, remarcar, cancelar| E[internal/interview]
    E -->|4. entrevista e mudança, juntas| B
    B -->|5. conta com mudança| T[internal/calendar, em segundo plano]
    T -->|6. agenda e eventos| K[internal/google]
    K -->|6. HTTP, fora da transação| G
    T -->|7. o que foi confirmado| B
    B -->|8. estado| P
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | "conectado" no portal hoje é um sim ou não local; na API vira `estado`, com cinco valores. Quem lê é `frontend/src/estado/integracoes.ts`; o ajuste é da #38 |
| stored data | nothing to migrate - as três tabelas nascem aqui; `interview` ganha uma restrição única em `(id, account_id)`, que já vale porque `id` é único |
| readers | nenhum hoje; o portal passa a ler na #38, e a #39 usa a mesma conexão |
| shared code | criar, remarcar, cancelar e desfazer somam uma mudança na mesma transação: `Interviews.save` e `Interviews.change` - callers (`grep -rn "\.save(\|\.change(" backend/internal/interview`): `backend/internal/interview/interview.go`, `backend/internal/interview/change.go` (criteria 17, 33) |
| shared code | o cookie de tentativa sai de `internal/auth` para um pacote que os dois usam: `cookieJar` - callers (`grep -rn "cookies\.\|cookieJar" backend/internal/auth`): `backend/internal/auth/auth.go`, `backend/internal/auth/login.go`, `backend/internal/auth/session.go`, `backend/internal/auth/access.go` (criterion 33) |
| shared code | `app.Routes` continua igual para os testes, e `backend/cmd/api/main.go` passa a ligar também a tarefa - callers (`grep -rn "app.Routes" backend`): `backend/cmd/api/main.go`, `backend/internal/app/app_test.go`, `backend/internal/application/harness_test.go`, `backend/internal/interview/harness_test.go` (criteria 22, 33) |
| shared code | `config.Carregar` lê as variáveis do Google - callers (`grep -rn "config.Carregar" backend`): `backend/cmd/api/main.go`, `backend/internal/config/config_test.go` (criteria 31, 32) |

```mermaid
erDiagram
    ACCOUNT ||--o{ INTERVIEW : "marca"
    ACCOUNT ||--o| GOOGLE_CONNECTION : "conecta"
    GOOGLE_CONNECTION ||--o{ GOOGLE_CALENDAR : "criou"
    INTERVIEW ||--o{ GOOGLE_EVENT : "vira"
    GOOGLE_CALENDAR ||--o{ GOOGLE_EVENT : "guarda"
```

New: `google_connection`, uma por conta; `google_calendar`, cada agenda que a API criou, uma por conta Google em uso normal; e `google_event`, um por entrevista em cada agenda. One-way constraints: `google_connection.account_id` primary key (door 1), `google_calendar.(account_id, google_id)` unique (door 1), `google_event.(interview_id, calendar_id)` primary key (door 2), `google_event.(interview_id, account_id)` references `interview.(id, account_id)` (door 2).

A conexão:

```mermaid
stateDiagram-v2
    [*] --> desconectada
    desconectada --> conectada : conectar no Google, ou religar com a credencial guardada
    conectada --> desconectada : desconectar
    conectada --> reconectar : o Google recusa a credencial
    reconectar --> conectada : conectar no Google
    reconectar --> desconectada : desconectar
    conectada --> agenda_apagada : a agenda não existe mais no Google
    agenda_apagada --> conectada : Sincronizar, ou conectar no Google
    agenda_apagada --> desconectada : desconectar
```

O evento na agenda em uso, que a pessoa também pode mudar:

```mermaid
stateDiagram-v2
    [*] --> Ausente
    Ausente --> Publicado : a entrevista não terminou nem está cancelada
    Publicado --> Publicado : a entrevista ou o lembrete muda aqui
    Publicado --> Editado : a pessoa edita no Google
    Editado --> Publicado : a entrevista ou o lembrete muda aqui
    Publicado --> Ausente : a entrevista é cancelada aqui
    Publicado --> ApagadoLa : a pessoa apaga ou move para outra agenda no Google
    ApagadoLa --> Publicado : a entrevista ou o lembrete muda aqui, com id novo
    ApagadoLa --> Ausente : a entrevista é cancelada aqui
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `GET /v1/google-calendar` | nada | a conexão | `200`, `401` | quem tem sessão; sem ela, 401 |
| `PATCH /v1/google-calendar` | `enviarEntrevistas`, `lembrete`, um ou os dois | a conexão | `200`, `400`, `401`, `403`, `409`, `413`, `422`, `503` | quem tem sessão; sem ela, 401; origem estranha, 403 |
| `GET /v1/google-calendar/connect` | nada; abre como página | vai para o Google | `302` | quem tem sessão; sem ela, volta ao portal com `erro_google=sem_sessao` |
| `GET /v1/google-calendar/callback` | `state`, `code` ou `error`, do Google | volta ao portal | `302` | o navegador e a conta que começaram; os outros voltam com `erro_google` |
| `POST /v1/google-calendar/reconnect` | nada | a conexão | `200`, `401`, `403`, `409`, `503` | quem tem sessão; sem ela, 401; origem estranha, 403 |
| `POST /v1/google-calendar/disconnect` | nada | a conexão | `200`, `401`, `403`, `503` | quem tem sessão; sem ela, 401; origem estranha, 403 |
| `POST /v1/google-calendar/sync` | nada | a conexão, em até 10 s | `200`, `401`, `403`, `409`, `503` | quem tem sessão; sem ela, 401; origem estranha, 403 |

A conexão tem `estado` (`indisponivel`, `desconectada`, `conectada`, `reconectar`, `agenda_apagada`), `enviarEntrevistas`, `lembrete` (10, 30 ou 60), `sincronizando` (há envio em andamento, ou prestes a começar porque algo mudou e não há espera depois de uma falha), `sincronizadaEm` (milissegundos ou nulo), `pendentes`, `recusadas`, `googleComFalha` e `podeReligar` (há credencial guardada, então religar não abre o Google).

A volta ao portal é `PORTAL_URL/?google=conectada#integracoes` ou `PORTAL_URL/?erro_google=<código>#integracoes`, com `sem_sessao`, `pedido_invalido`, `cancelada`, `sem_permissao`, `codigo_recusado`, `google_indisponivel`, `indisponivel` ou `erro_interno`.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Conexão | `google_connection(account_id uuid primary key references account on delete cascade, connected boolean not null, credential bytea, calendar_id uuid, may_create_calendar boolean not null, problem text check (problem in ('reconectar', 'agenda_apagada')), sending boolean not null default true, reminder_minutes integer not null default 30 check (reminder_minutes in (10, 30, 60)), change_count bigint not null default 0, synced_count bigint not null default 0, synced_at timestamptz, failures integer not null default 0, retry_at timestamptz, lease_token uuid, lease_until timestamptz)` e `google_calendar(id uuid primary key default uuidv7(), account_id uuid not null references google_connection on delete cascade, google_id text not null, created_at timestamptz not null default now(), unique (account_id, google_id), unique (id, account_id))`; `google_connection.(calendar_id, account_id)` references `google_calendar.(id, account_id)`, e `google_event.(calendar_id, account_id)` também, para a agenda em uso e a de cada evento serem sempre da mesma conta. A reserva dura 60 s e é renovada antes de cada chamada, que tem limite de 10 s; o resultado só é gravado com a mesma reserva, menos o id de uma agenda recém-criada, que é sempre guardado. Conectar, desconectar e desligar o envio apagam `lease_token`. Ao liberar, `lease_until` fica com a hora em que a vez acabou, e a conta que espera há mais tempo vai primeiro (23). `may_create_calendar` vira verdadeiro quando a pessoa conecta, religa ou sincroniza, e falso quando uma agenda fica em uso; antes de criar, a API procura nas agendas conhecidas, da mais nova para a mais antiga | só o id da agenda atual na conexão - voltar para uma conta Google anterior criaria outra agenda, com tudo em dobro; trava do PostgreSQL durante a sincronização - prenderia uma conexão do banco enquanto o Google responde, e o card pede para não fazer isso |
| 2. Vínculo do evento | `google_event(interview_id uuid not null, calendar_id uuid not null references google_calendar on delete cascade, account_id uuid not null, generation integer not null default 0, present boolean not null, sent_version timestamptz, sent_reminder integer, refused_version timestamptz, primary key (interview_id, calendar_id), foreign key (interview_id, account_id) references interview (id, account_id) on delete cascade)`. Id do evento: o uuid da entrevista sem hifens e, da geração 1 em diante, mais `g` e o número da geração. A linha é gravada antes da primeira chamada, e a geração nova antes de criar com ela | deixar o Google criar o id - se a resposta se perder, a API não sabe o id e cria outro evento |
| 3. Credencial cifrada | AES-256-GCM: `0x01`, os 8 primeiros bytes do SHA-256 da chave, 12 bytes aleatórios e o texto cifrado, com o `account_id` como dado autenticado. Chave em `GOOGLE_CHAVE_CREDENCIAIS`, 32 bytes em base64 | texto puro - quem copia o banco usa as agendas de todos (resposta Q10); sem dizer qual chave cifrou - subir uma vez com a chave errada desconectaria todos para sempre |
| 4. Aviso de mudança | quem grava em `interview` soma 1 em `google_connection.change_count` da conta e apaga `retry_at`, na mesma transação. Há o que enviar quando `change_count > synced_count` | comparar todas as entrevistas a cada 5 s - uma conta com 10.000 seria lida inteira o tempo todo; chamar o Google no pedido - a falha dele derrubaria o agendamento |
| 5. Contrato | as sete rotas e os campos de `Surface`: rotas em inglês, campos em português (AD-005), datas em milissegundos (AD-006) | tokens ou id da agenda na resposta - o portal não precisa deles, e o card manda mantê-los fora do navegador |
| 6. Variáveis de ambiente | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CHAVE_CREDENCIAIS` e `GOOGLE_FALSO` | exigir todas para a API subir - resposta Q11: sem nenhuma, a API sobe com a agenda indisponível |

- Nothing else in this change is hard to reverse

## Criteria

### S1: Conectar e ver a entrevista no Google (P1)

A pessoa autoriza, e as entrevistas que ela já tinha aparecem em uma agenda do FastApply.

**Acceptance Criteria**

1. WHEN a pessoa logada abre `/v1/google-calendar/connect` THEN o sistema SHALL redirecionar para o Google pedindo só `calendar.app.created`, com `access_type=offline` e `prompt=consent select_account`, e gravar um cookie `HttpOnly` desta tentativa, que vale 10 minutos
2. WHEN a pessoa autoriza THEN o sistema SHALL voltar ao portal com `google=conectada`, responder `estado` `conectada`, e criar uma única agenda "FastApply" na conta Google dela
3. WHEN a conexão termina THEN o sistema SHALL criar um evento para cada entrevista que não terminou e não está cancelada, sem outra ação da pessoa
   - marcada antes de conectar → vai; em andamento → vai; terminou há um minuto → não vai; cancelada → não vai
4. The evento SHALL ter o título `<titulo> · <empresa>`, a descrição com o cargo e "Criado pelo FastApply", o início e o fim nos instantes da entrevista com o `fuso` dela, um lembrete `popup`, `visibility: private` e nenhum convidado
   - 23:30 com 60 minutos em `America/Sao_Paulo` → termina 00:30 do dia seguinte; `Europe/Lisbon` → o evento leva `Europe/Lisbon`; notas, plataforma e etapa → não aparecem em nenhum campo; `Dev <Sênior> & Cia` → o texto aparece igual no Google
5. WHEN a sincronização roda de novo sem mudança THEN o sistema SHALL não chamar o Google para nenhum evento, e a agenda SHALL continuar com um evento por entrevista
6. WHEN qualquer rota ou sincronização termina, com sucesso ou erro, THEN os logs SHALL não conter credencial, código, título, empresa, cargo, id da agenda nem `GOOGLE_CLIENT_SECRET`
7. IF a volta do Google não começou neste navegador, começou em outra conta do FastApply, passou de 10 minutos ou repete uma tentativa já usada THEN o sistema SHALL voltar com `erro_google=pedido_invalido`, sem mudar conexão nenhuma
8. IF uma conta consulta, ajusta, sincroniza, religa ou desconecta THEN o sistema SHALL agir só na conexão dela
   - Maria conectada e João não → João vê `desconectada`, e o desconectar dele não afeta Maria
9. The credencial SHALL ser gravada cifrada, não aparecer em nenhuma resposta e só abrir com a mesma chave e na mesma conta
   - a credencial de Maria copiada para a linha de João → não abre, e João fica em `reconectar`
10. IF a pessoa recusa, desmarca a permissão da agenda, ou o Google falha na volta THEN o sistema SHALL voltar com `cancelada`, `sem_permissao` ou `google_indisponivel`, e manter a conexão que existia antes

### S2: Acompanhar as mudanças (P1)

Remarcar, cancelar e trocar o lembrete chegam ao evento certo.

**Acceptance Criteria**

11. WHEN a pessoa remarca uma entrevista publicada THEN o sistema SHALL mudar só o evento dela, em segundos, mesmo que o horário novo ou o antigo já tenha passado
    - o Google falhou por uma hora, voltou, e a pessoa remarca → muda em segundos, sem esperar a próxima tentativa
12. WHEN a pessoa cancela uma entrevista publicada THEN o sistema SHALL apagar só o evento dela; WHEN desfaz o cancelamento e ela não terminou THEN o evento SHALL voltar, uma única vez
    - cancelar e desfazer três vezes → um evento; cancelar antes do primeiro envio → nenhum evento; a resposta do apagar se perde e a pessoa desfaz em seguida → o evento volta
13. WHEN a pessoa troca `lembrete` THEN o sistema SHALL atualizar os eventos que não terminaram, e SHALL não chamar o Google para os que terminaram
14. The lembrete do evento SHALL ser o maior entre 60, 30 e 10 que não passa da preferência e cujo aviso ainda está a pelo menos 1 minuto no futuro no momento do envio; IF nenhum cabe e a entrevista não começou THEN SHALL ser 0, na hora de começar; IF já começou THEN o evento SHALL ficar sem lembrete
    - preferência 60: faltam 50 min → 30; faltam 60 min → 30; faltam 62 min → 60; faltam 20 min → 10; faltam 8 min → 0; preferência 10 e faltam 3 horas → 10; preferência 30, marcada para daqui a 20 min → 10; remarcada depois para amanhã → volta à preferência
15. WHILE a entrevista e o lembrete não mudam no FastApply, o sistema SHALL deixar como está o evento que a pessoa editou ou apagou no Google
16. WHEN a entrevista ou o lembrete muda depois disso THEN o evento editado SHALL voltar aos dados do FastApply, e o apagado SHALL ser criado de novo, uma única vez
    - virou evento de dia inteiro ou que se repete → volta ao horário e a uma vez só; apagado há um minuto ou há meses → volta; a cor e os convidados que a pessoa pôs → ficam, e ninguém recebe e-mail do FastApply

### S3: Aguentar falhas e sincronizações simultâneas (P1)

O Google falha, a API reinicia ou dois pedidos chegam juntos, e nada se perde nem se repete.

**Acceptance Criteria**

17. WHILE o Google está fora do ar ou limitando chamadas, marcar, remarcar, cancelar e desfazer SHALL responder como sem o Google, e a conexão SHALL mostrar `googleComFalha` verdadeiro e quantas estão em `pendentes`
18. IF duas sincronizações da mesma conta rodam ao mesmo tempo, na mesma API ou em duas cópias dela, THEN o Google SHALL ficar com uma agenda e um evento por entrevista
19. IF a resposta do Google se perde depois de ele criar o evento, ou a API para no meio, THEN a próxima sincronização SHALL continuar de onde parou, sem repetir evento
    - API encerrada à força com a conta reservada → outra sincronização assume em até 60 s; a resposta perdida é a da criação da agenda → a próxima cria outra, todos os eventos ficam em uma só, e a que sobra fica vazia
20. IF o Google recusa a credencial com `invalid_grant`, a permissão foi removida, ou a credencial foi cifrada com outra chave THEN o `estado` SHALL virar `reconectar`, `podeReligar` SHALL ser falso, e as chamadas SHALL parar até a pessoa conectar de novo
    - a API subiu com outra chave e depois voltou à certa → `conectada` de novo, sem a pessoa fazer nada; `invalid_client`, que é erro de configuração → falha temporária, e não pede nada à pessoa; 403 em um evento só, com a agenda acessível → id novo para ele, e a conexão continua `conectada`
21. IF o Google responde 429, 5xx, limite em 403 ou não responde em 10 s THEN o sistema SHALL tentar de novo depois de 1 minuto, dobrando a espera até 15 minutos, com uma variação de até 1 segundo; o primeiro sucesso SHALL zerar a espera, e uma mudança da pessoa SHALL tentar na hora
22. WHEN a API é encerrada THEN a tarefa SHALL não começar outra chamada, terminar a que está em andamento e liberar a conta, dentro dos 20 s de encerramento
23. WHILE há mais de 50 entrevistas para enviar, a sincronização SHALL enviar até 50 por vez e dar a vez a outras contas antes de continuar
    - conta A com 200 e conta B com 1, ao mesmo tempo → a de B chega antes de A terminar
24. IF o Google recusa um evento com 400 THEN o sistema SHALL contá-lo em `recusadas`, enviar os outros, e só tentar esse de novo quando a entrevista mudar ou a pessoa sincronizar

### S4: Controlar a conexão (P1)

A pessoa pausa, sincroniza na hora, desconecta e volta.

**Acceptance Criteria**

25. WHEN a pessoa manda `POST /v1/google-calendar/sync` conectada e com o envio ligado THEN o sistema SHALL tentar na hora, sem esperar a próxima tentativa, e responder em até 10 s; `sincronizadaEm` SHALL mudar só quando tudo o que havia foi confirmado
    - 200 entrevistas → responde com `sincronizando` verdadeiro e `pendentes` maior que zero, e o resto continua sozinho; o Google falha → 200 com `googleComFalha` verdadeiro e `sincronizadaEm` antiga; desconectada, em `reconectar` ou com o envio desligado → 409 `conflito`
26. WHILE `enviarEntrevistas` é falso, o sistema SHALL não começar nenhuma chamada ao Google para a conta; a que já estava em andamento pode terminar
27. WHEN a pessoa religa o envio THEN o sistema SHALL enviar tudo o que mudou na pausa
    - remarcada na pausa → muda; cancelada na pausa → some; marcada na pausa → aparece
28. IF `lembrete` não é 10, 30 nem 60, `enviarEntrevistas` não é booleano, ou nenhum dos dois vem THEN o sistema SHALL responder 422 citando o campo, sem mudar nada; IF a pessoa está desconectada THEN 409 `conflito`
29. WHEN a pessoa desconecta THEN o `estado` SHALL virar `desconectada`, os eventos SHALL ficar no Google, nenhuma chamada nova SHALL começar, e a credencial e a permissão SHALL continuar guardadas
30. WHEN a pessoa religa com a credencial guardada THEN o sistema SHALL voltar a `conectada` sem abrir o Google, na mesma agenda, sem repetir eventos e com o que mudou no intervalo; IF não há credencial, ou o estado é `reconectar`, THEN 409 `conflito`
    - conectar no Google com a mesma conta → mesma agenda, sem repetir; com outra conta → agenda nova nela, com as entrevistas que não terminaram, e os eventos da conta antiga ficam lá
    - conta A, depois B, depois A de novo → a agenda que A já tinha, atualizada com o que mudou, sem evento em dobro; trocar de conta durante um envio → a conta nova recebe todas
    - a agenda foi apagada no Google enquanto conectada → `estado` vira `agenda_apagada` e nada é enviado nem recriado sozinho; Sincronizar → agenda nova com as que não terminaram; religar depois de apagar a agenda → agenda nova

### S5: Configurar e documentar (P1)

Quem sobe a API ou liga o portal sabe o que esperar.

**Acceptance Criteria**

31. WHERE nenhuma variável do Google está definida, a API SHALL subir, avisar no log que a agenda está desligada e responder `estado` `indisponivel`; as rotas que mudam a conexão SHALL responder 503 `google_indisponivel`, e `connect` SHALL voltar ao portal com `erro_google=indisponivel`
32. IF só parte das variáveis está definida, a chave não tem 32 bytes em base64, ou `GOOGLE_FALSO=true` fora de desenvolvimento e de `localhost` THEN a API SHALL não subir e dizer qual variável arrumar, sem mostrar o valor
33. The login, as candidaturas e as entrevistas SHALL responder como antes, com os testes da #5, da #6 e da #33 sem mudança no que conferem
34. WHERE `GOOGLE_FALSO=true`, a API SHALL oferecer uma página local para escolher entre duas contas, recusar ou desmarcar a permissão, e ver os eventos de cada conta; o `backend/README.md` SHALL explicar como criar o aplicativo no Google, o endereço de retorno, cada variável, a validade de 7 dias em modo de teste, por que o Gmail do robô (#36) deve usar outro projeto Google, e que mover o evento para outra agenda o tira do alcance do FastApply
35. The `backend/api/openapi.yaml` SHALL descrever as sete rotas, cada estado, status e código de retorno; um teste SHALL falhar se uma rota ou resposta divergir dele

## Out of scope

| Excluded | Why |
| --- | --- |
| Ligar o cartão Google do portal | é a #38; lá o texto de desconectar precisa dizer que o acesso continua guardado e como removê-lo na conta Google, e o de trocar de conta, que os eventos antigos ainda avisam |
| Ler convites e trazer mudanças do Google | é a #39, e a #35 exclui ler convites pessoais |
| Convidar recrutadores e entrar com o Google | a #35 exclui |
| Escolher entre apagar ou manter o evento cancelado | resposta Q3, deixada com a recomendação: o evento some, e o histórico fica no FastApply. A #38 não tem controle para isso; dá para acrescentar a preferência depois sem quebrar o contrato |
| Criar o aplicativo no Google Cloud e testar com o Google de verdade | resposta Q14: só documentar. A tela do Google Cloud diz se a permissão exige verificação, e isso precisa ser visto antes de publicar |
| Seguir um evento que a pessoa moveu da agenda FastApply para outra | a permissão que o card manda usar não alcança as outras agendas: o movido fica com o horário antigo e ainda avisa. Remarcar cria outro na agenda FastApply. O README e o portal (#38) precisam avisar |
| Apagar a agenda vazia que pode sobrar se a resposta da criação se perder | a permissão não lista agendas, então a API não sabe que ela existe. Não tem eventos nem avisos, e a pessoa pode apagar |
| Trocar a chave das credenciais sem reconectar | ninguém pediu; trocar a chave leva todos a `reconectar` |
| Avisar a pessoa por e-mail ou Discord quando a conexão cai | ninguém pediu; o `estado` mostra |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Entrevista cancelada | o evento some, sem preferência | user delegated - resposta Q3: "Veja o que for mais recomendado." | y |
| Espera máxima entre tentativas | de 1 minuto até 15 minutos, dobrando | o resumo aceito em Q15 dizia até 1 hora; a revisão mostrou que, quando o Google volta, uma entrevista próxima ainda poderia esperar 1 hora e perder o aviso; resposta Q17 | y |
| Botão Sincronizar | responde em até 10 s, e o resto continua sozinho | apresentado no resumo e aceito em Q15 | y |
| Volta do Google | tela de Integrações do portal, com o resultado | apresentado no resumo e aceito em Q15 | y |
| Uma conta Google por vez | trocar deixa os eventos na conta antiga, e eles ainda avisam | apresentado no resumo e aceito em Q15 | y |
| Quem vê os detalhes do evento | `visibility: private`, para um colega com acesso à agenda da pessoa ver só "ocupado" | a agenda pode ser de uma conta do trabalho atual, e o evento diz que ela procura emprego; resposta Q16 | y |

**Open questions:** none - all resolved or logged above.

## Answers

- Q1 quando envia: "Sozinho e pelo botão (Recomendado)" - criteria 3, 11, 25
- Q2 quais entrevistas: "Todas as que não terminaram (Recomendado)" - criterion 3
- Q3 entrevista cancelada: "O sistema poderia dar essa opção de escolha ao usuário. Por que? o evento sumir é melhor visualmente, pois evita poluição. Porém existem usuários que gostam de ter controle de historico da propria agenda para saber o que aconteceu no seu passado. Veja o que for mais recomendado." - criterion 12 / Assumptions / Out of scope
- Q4 conteúdo do evento: "Título, empresa e cargo (Recomendado)" - criterion 4
- Q5 evento mudado ou apagado no Google: "Deixar até mudar no FastApply (Recomendado)" - criteria 15, 16
- Q6 agenda apagada no Google: "Parar e esperar o botão (Recomendado)" - criterion 30
- Q7 troca do lembrete: "Eu seleciono a opção "Para todas as futuras (recomendado". Porém estou pensando em uma situação especifica e quero que você trate isso junto com essa decisão: Supondo que eu tenha uma entrevista daqui 50 minutos. Por padrão, o sistema vai me notificar faltando 30 minutos, correto? Porém, se a entrevista é daqui 50 minutos e eu mudo agora para receber notificação 1 hora antes da entrevista? Junto com essa decisão, eu queria que entrasse uma verificação para tratar essa situação específica." - criteria 13, 14
- Q7b aviso que já passou: "Usar o maior que ainda cabe (Recomendado)" - criterion 14
- Q8 pausar e religar: "Envia o que mudou na pausa (Recomendado)" - criteria 26, 27
- Q9 desconectar: "Não apagar em nenhum, a permissao persiste" - criteria 29, 30 / AD-011
- Q10 guardar a credencial: "Criptografada, chave fora do banco (Recomendado)" - criterion 9 / door 3 / AD-009
- Q11 sem Google configurado, "Liga, com a agenda indisponível": "1A" - criteria 31, 32
- Q12 religar com um clique na mesma conta, e trocar de conta pelo Google: "2A" - criterion 30
- Q14 aplicativo no Google Cloud, só documentar: "3A" - criterion 34 / Out of scope
- Q15 resumo das decisões, das escolhas da recomendação e da lista do que nunca pode acontecer: "pode seguir e escrever o plano com a tlc-spec-lean" - Must never / Assumptions
- Q16 quem vê os detalhes do evento, "o evento é privado": "1A" - criterion 4 / Must never / Assumptions
- Q17 espera máxima entre tentativas, "15 minutos": "2A" - criterion 21 / Assumptions

## Differences from the source

None - the request came with no screen to match

## Sources

- https://github.com/lucasmarujo/FastApply/issues/35 - binding - critérios de aceite, escopo e notas técnicas
- https://developers.google.com/workspace/calendar/api/auth?hl=pt-br - binding - a permissão que o card manda usar
- https://github.com/lucasmarujo/FastApply/issues/38 e https://github.com/lucasmarujo/FastApply/issues/39 - non-binding - o que os cards seguintes vão ler
- `frontend/src/componentes/integracoes/CartaoGoogle.tsx` - non-binding - os controles que a #38 vai ligar a este contrato
