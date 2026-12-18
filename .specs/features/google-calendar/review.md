# Revisão: Sincronizar entrevistas com o Google Calendar (#35)

**Revisado:** commits 8aee59c..1dc2ae0 (tudo depois de 9cc69b8) e a única mudança sem commit (`plan.md`, linha `Review`).
**Como:** li o pedido, a #35 (`gh issue view 35`), cada resposta de `## Answers` e cada linha de `## Must never` contra o código; rodei `go vet ./...` e `go test ./...` no Docker (tudo passa; nenhum arquivo de teste que já existia mudou, critério 33); rodei uma sonda descartável (um `_test.go` copiado para `backend/internal/calendar/` só para a execução e apagado logo depois; cada teste cria e apaga o próprio banco) e fiz chamadas somente leitura, sem sessão, à API que roda em `localhost:8080`. Não mexi nos dados da API em execução.
**Telas:** a feature é só backend, e `.specs/features/google-calendar/captures/` não existe. Não há captura para inventariar.

## Verdict

Atende ao pedido, às respostas Q1-Q17 e aos 35 critérios, com uma exceção que a sonda confirmou: uma pausa, uma desconexão ou o encerramento da API que chega enquanto a sincronização lê um evento não impede que ela comece a chamada seguinte, e o evento muda no Google depois do sinal. Isso quebra a linha 8 de `## Must never` e os critérios 22, 26 e 29. A correção é pequena (renovar a reserva antes de cada chamada, como o plano manda), mas precisa ser feita antes do merge.

## Findings

### 1. Uma chamada nova ao Google começa depois de pausar, desconectar ou encerrar

- **Quebra:** `## Must never`, linha "Algo ser enviado com o envio desligado ou a conta desconectada", cujo mecanismo é "Antes de cada chamada, a sincronização renova a reserva"; critério 26 ("não começar nenhuma chamada ao Google"); critério 29 ("nenhuma chamada nova SHALL começar"); critério 22 ("a tarefa SHALL não começar outra chamada").
- **Causa:** em `backend/internal/calendar/sync.go`, `put()` só chama `p.renew()` no começo de cada entrevista (em `run`) e depois de trocar de geração. Estas sequências correm sem renovar a reserva e sem olhar `p.stop`: `GetEvent` -> `UpdateEvent`; `InsertEvent` (409) -> `GetEvent` -> `UpdateEvent`; `DeleteEvent` (404/403) -> `CheckCalendar`; e o `checkCalendar` depois de um 404. No pior caso, depois do sinal de parar ainda começam até 3 chamadas de 10 s, ou 30 s, mais que os 20 s de encerramento do critério 22. Depois disso, `SentGoogleEvent` grava o resultado sem conferir a reserva.
- **Sonda:** `TestProbeCallAfterStop` (sem `-count` em cache). Uma entrevista publicada é remarcada de +48 h para +50 h. A sincronização roda com `Hold("read the event")`. Com a leitura presa, o teste manda (a) `PATCH /v1/google-calendar {"enviarEntrevistas": false}`, (b) `POST /v1/google-calendar/disconnect` ou (c) cancela o contexto da tarefa. Depois solta a leitura.
- **Resultado:** nos três casos, `Calls()` contou 2 chamadas a partir do sinal (a leitura presa e um `PUT` que começou depois dele), e o evento no Google mudou de `2026-12-20T00:27:00-03:00` para `2026-12-20T02:27:00-03:00`:
  - pausa: `calls = 2`, o evento mudou, e a conexão ficou `{estado: conectada, enviarEntrevistas: false, pendentes: 0}`
  - desconexão: `calls = 2`, o evento mudou, e a conexão ficou `{estado: desconectada, pendentes: 0}`
  - encerramento: `calls = 2`, e o evento mudou
- Os testes que existem (`TestPausingStartsNoNewCall`, `TestStoppingFinishesTheCallInFlightAndStartsNoOther`, `TestDisconnectingKeepsTheEventsAndStopsTheCalls`) só prendem `create the event`, que é uma chamada única, e por isso não pegam isso.

## Notes

- A sonda foi um `_test.go` descartável no pacote `calendar_test`, em bancos que o próprio teste cria e apaga. A cópia ficou numa pasta temporária fora do repositório, e nenhum arquivo ficou nele; a sonda virou o teste `TestNoCallStartsAfterAPauseADisconnectOrAStop`.
- `go vet ./...` e `go test ./...` passam (calendar 25,8 s). Os únicos arquivos de teste no diff são novos, então os testes da #5, da #6 e da #33 não mudaram (critério 33).
- API em `localhost:8080`, só leitura e sem sessão: `/healthz` 200; `GET /v1/google-calendar` 401 `sem_sessao`; `/connect` e `/callback` 302 para `/?erro_google=sem_sessao#integracoes`; `POST /sync` com `Origin` de outro site 403 `origem_recusada`.
- `StartGoogleEvent`, `SentGoogleEvent`, `NextGoogleGeneration` e `RefuseGoogleEvent` não conferem `lease_token`, ao contrário da door 1 ("o resultado só é gravado com a mesma reserva"). Isso é inofensivo enquanto a reserva não vence no meio de uma passada, mas uma passada presa por mais de 60 s, com outra assumindo, pode pular uma geração e deixar um evento órfão. Sem sonda, porque exige travar o banco.
- `sincronizadaEm` avança mesmo quando há eventos recusados com 400 (`FinishGoogleSync` roda depois de `RefuseGoogleEvent`). O critério 25 diz "só quando tudo o que havia foi confirmado", e só `recusadas` mostra a diferença.
- `failures` (a espera dobrada) só zera em `FinishGoogleSync`, ou seja, depois do último lote. Com mais de 50 entrevistas, um lote que deu certo não "zera a espera" (critério 21) até a conta terminar.
- O botão Sincronizar só tenta de novo os recusados que caem no primeiro lote de 50. Os recusados dos lotes seguintes não são tentados de novo.
- A descrição escapa o HTML do cargo (`Cargo: Dev &lt;Sênior&gt; &amp; Cia`), e o teste confere exatamente isso. O critério 4 pede que o texto "apareça igual no Google", e só dá para conferir isso no Google de verdade (web, Android, iOS).
- `remove()` trata um 403 no `DELETE` de um evento como "já apagado" e grava `present = false`. Se o evento ainda existir, ele fica no Google, com aviso, de uma entrevista cancelada. `## External behavior` só fala de 403 ao mudar um evento.
- `POST /reconnect` também é aceito com a conexão já `conectada`, inclusive em `agenda_apagada`, e aí faz o mesmo que Sincronizar (cria uma agenda nova). O diagrama de estados só mostra religar a partir de `desconectada`. Inofensivo.
- `GOOGLE_FALSO=true` junto com `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` preenchidos usa o Google de mentira sem avisar que as outras variáveis foram ignoradas.
- `/v1/google-calendar/connect` e `/callback` não têm o limite de tentativas que o login do Discord tem (`limitAttempts`).
- Uma passada do botão Sincronizar que começa durante o encerramento pode cair depois de `passes.Wait()`. Ela sai logo porque `c.life` já acabou, mas o reuso do `WaitGroup` fica fora da regra de `Add` antes de `Wait`.
- Só dá para conferir no Google de verdade (fora do escopo, resposta Q14): se a tela do Google Cloud exige verificação para `calendar.app.created`; se uma agenda apagada pela pessoa responde 404 em `calendars.get` ou fica numa lixeira que ainda responde; se o acesso vence em 7 dias no modo Teste e vira `reconectar`; e se o endereço de retorno pelo portal (`/v1` repassado pela Vercel) funciona.
