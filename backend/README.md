# API do FastApply

API em Go que guarda os dados e vai ligar o portal, o robô e o MCP.

Hoje ela tem o login pelo Discord, guarda as candidaturas e as entrevistas de cada pessoa e leva as entrevistas para uma agenda do FastApply no Google. O portal já usa o login, mas ainda mostra candidaturas e agenda de exemplo.

## Rodar

O jeito mais simples é subir tudo com Docker, pela raiz do repositório: veja [Tudo com Docker](../README.md#tudo-com-docker). O passo a passo abaixo roda a API direto na sua máquina.

Precisa do [Go](https://go.dev/dl/) e do [Docker](https://www.docker.com/products/docker-desktop/), que sobe o banco. A versão do Go está no `go.mod`, e o próprio Go baixa a certa se a sua for outra.

Só na primeira vez, crie a configuração:

```sh
cd backend
cp .env.example .env
```

Depois, suba o banco pela raiz do repositório e a API em `backend/`:

```sh
docker compose up -d --wait database
cd backend
go run ./cmd/api
```

As tabelas são criadas sozinhas. Para conferir, abra http://localhost:8080/healthz: a resposta é `{"status":"ok"}`. Para parar a API, aperte `Ctrl+C`: ela termina os pedidos em andamento antes de sair.

> Use sempre `localhost`, e não `127.0.0.1`: o cookie do login só vale no endereço em que ele começou.

### Entrar

1. Abra http://localhost:8080/v1/auth/discord.
2. Escolha uma pessoa na página do **Discord de mentira**. Ele vem ligado no `.env.example`, para ninguém precisar de credencial.
3. Você volta para o endereço do portal. Se o portal não estiver no ar, o navegador mostra um erro, mas o login já valeu.
4. Abra http://localhost:8080/v1/account e veja a conta.

### Ver as rotas

Com a API no ar, abra http://localhost:8080/docs. É o Swagger, com todas as rotas, respostas e erros. Depois de entrar, dá para testar as rotas ali mesmo. O contrato puro fica em http://localhost:8080/openapi.yaml.

### Usar as candidaturas e as entrevistas

Duas regras evitam perder dados. Quem chama a API precisa seguir as duas, nas candidaturas e nas entrevistas:

- **Ao criar**, mande o cabeçalho `Idempotency-Key` com um código único por envio, como um UUID. Se a resposta não chegar, repita com o mesmo código e os mesmos dados: a API devolve o que já existe, sem criar outro.
- **Ao mudar**, mande a `atualizadaEm` que está na tela: na candidatura, ao mudar etapa ou notas; na entrevista, ao remarcar ou cancelar. Se a resposta for 409, ela mudou em outro lugar: busque de novo antes de repetir.

Uma entrevista guarda o `inicio` como instante, em milissegundos, e o `fuso` em que a pessoa marcou, com nome IANA, como `America/Sao_Paulo`. A consulta por período traz as entrevistas que tocam o período, sem as canceladas.

### Contato com recrutadores

A pessoa cuida das preferências (`/v1/recruiter-contacts/settings`) e vê o histórico (`/v1/recruiter-contacts`). O robô, depois de [conectado](#conectar-um-robô), usa duas rotas:

- `POST /v1/robo/contatos` pede autorização para um e-mail. Só envia quem recebe 201 com `autorizado` verdadeiro. Repetir a `Idempotency-Key` devolve a mesma tentativa, sem autorizar de novo, porque o e-mail pode já ter saído. Quando não pode, o `codigo` do erro diz o motivo: `automacao_desligada`, `sem_consentimento`, `teto_diario` ou `contato_repetido`.
- `PUT /v1/robo/contatos/{id}/resultado` guarda o resultado, que não muda mais. Só o robô que pediu a autorização registra. Só `nao_enviado` e `falha_confirmada` liberam outra tentativa e devolvem a vaga do dia. `desconhecido` nunca libera.

### Conectar um robô

1. A pessoa, logada, gera um código em `POST /v1/robot-devices/pairing-codes`. Ele tem 8 letras e números, vale por 10 minutos e uma vez só. Gerar outro cancela o anterior.
2. No computador dela, o robô troca o código por uma credencial `fa_robo_...` em `POST /v1/robo/pareamento`. A credencial só aparece nessa resposta.
3. O robô manda a credencial em `Authorization: Bearer ...` nas outras rotas `/v1/robo/` e avisa que está ligado em `POST /v1/robo/pulso`, a cada 30 segundos. Sem pulso por 90 segundos, ele aparece desligado.

`GET /v1/robot-devices` mostra os robôs da conta, e `DELETE /v1/robot-devices/{id}` desconecta um na hora. Cada conta pode ter até 10. O banco guarda só o hash do código e da credencial. A credencial não abre as rotas da pessoa, e a sessão da pessoa não abre as do robô.

### Entrar com o Discord de verdade

1. Em https://discord.com/developers/applications, crie um aplicativo.
2. Em **OAuth2 > Redirects**, adicione `http://localhost:8080/v1/auth/discord/callback`.
3. No `.env`, mude `DISCORD_FALSO` para `false` e preencha `DISCORD_CLIENT_ID` e `DISCORD_CLIENT_SECRET`.

Só entra quem é membro do servidor em `DISCORD_SERVIDOR_ID`. Não precisa de bot. Quem hospeda a própria cópia usa o ID do próprio servidor.

### Ligar o Google Agenda

A API cria uma agenda **FastApply** na conta Google da pessoa e mantém nela as entrevistas que não terminaram, com lembrete. Remarcar, cancelar e trocar o lembrete chegam ao evento em segundos. A API não convida ninguém, e só lê os outros compromissos da pessoa se ela ligar a busca de convites.

O `.env.example` liga o **Google de mentira**, para ninguém precisar de credencial:

1. Entre e marque uma entrevista, como em [Entrar](#entrar).
2. Abra http://localhost:8080/v1/google-calendar/connect e escolha uma conta na página do Google de mentira. Lá dá para recusar ou entrar sem marcar a permissão da agenda e ver como a API responde.
3. Abra http://localhost:8080/v1/google-calendar para ver o estado da conexão, e http://localhost:8080/v1/dev/google/agenda para ver os eventos que chegaram em cada conta.

O Google de mentira guarda tudo na memória: reiniciar a API apaga as agendas dele, mas não o que está no banco.

Como a API se comporta:

- **O envio é em segundo plano.** Marcar uma entrevista só grava no banco. A API envia em seguida, até 50 entrevistas por vez. Se o Google falhar ou limitar as chamadas, ela tenta de novo depois de 1 minuto, dobrando a espera até 15 minutos. Uma mudança da pessoa ou o botão Sincronizar (`POST /v1/google-calendar/sync`) tentam na hora.
- **A API confere os eventos a cada 15 minutos**, e logo depois do botão Sincronizar. Se a pessoa mudou o horário ou apagou um evento no Google, `GET /v1/google-calendar/divergences` mostra a diferença, sem mudar a entrevista nem o evento. Ela lê só os eventos que criou, um por um, até 25 por vez, e não lê nada com o envio pausado. A próxima mudança na entrevista restaura o evento.
- **A busca de convites é opcional e começa desligada.** `GET /v1/google-calendar/invites/connect` pede mais uma permissão ao Google, e `GET /v1/google-calendar/invites` lê a agenda principal da pessoa pelos próximos 30 dias, só quando ela pede. Nada do que aparece é gravado: de um convite ignorado fica um código que não revela o evento, e de um confirmado, a entrevista e o id do evento.
- **Um convite confirmado não vai para a agenda FastApply**, porque já está na da pessoa. A API confere só esses convites a cada 15 minutos, e a entrevista segue a mudança ou o cancelamento. Conectar de novo pelo Google desliga a busca, e a pessoa a liga outra vez.
- **Os eventos são privados.** Quem enxerga a agenda da pessoa, como um colega do trabalho, vê só "ocupado".
- **Desconectar mantém os eventos e o acesso.** Religar (`POST /v1/google-calendar/reconnect`) volta à mesma agenda sem abrir o Google. Para tirar o acesso, a pessoa o remove em https://myaccount.google.com/connections.
- **Trocar de conta Google** cria uma agenda na conta nova. Os eventos da antiga ficam lá, e ainda avisam.
- **Um evento movido para outra agenda sai do alcance do FastApply.** A permissão só alcança a agenda FastApply: o evento movido fica com o horário antigo e continua avisando, e remarcar cria outro na agenda FastApply.
- **Se a pessoa apagar a agenda FastApply**, o estado vira `agenda_apagada` e nada é enviado até ela apertar Sincronizar, que cria outra.

### Usar o Google de verdade

1. Em https://console.cloud.google.com, crie um projeto só para a agenda. **Não use o projeto do Gmail do robô (#36).** O Gmail pede permissões de e-mail, que o Google confere com outras exigências; em projetos separados, a tela de consentimento de cada um mostra só o que ele pede, e uma revisão ou bloqueio de um não para o outro.
2. Em **APIs e serviços**, ative a **Google Calendar API**.
3. Em **Google Auth Platform**, configure o aplicativo como **Externo**. Em **Acesso a dados**, adicione só a permissão `https://www.googleapis.com/auth/calendar.app.created`. Para oferecer a busca de convites, adicione também `https://www.googleapis.com/auth/calendar.events.readonly` e ligue `GOOGLE_CONVITES`. A tela diz se ela exige verificação antes de publicar.
4. Em **Clientes**, crie um cliente do tipo **Aplicativo da Web**. Em **URIs de redirecionamento autorizados**, adicione `http://localhost:8080/v1/google-calendar/callback`. No ar, use o endereço do portal, como `https://fastapply-three.vercel.app/v1/google-calendar/callback`, porque a hospedagem do portal repassa `/v1` para a API.
5. No `.env`, mude `GOOGLE_FALSO` para `false` e preencha `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_CHAVE_CREDENCIAIS`. Gere a chave com `openssl rand -base64 32`.

> [!WARNING]
> Enquanto o aplicativo está em modo **Teste**, só entram os usuários de teste cadastrados em **Público-alvo**, e o acesso vence em **7 dias**. Depois disso, a conexão vira `reconectar` e a pessoa precisa conectar de novo. O acesso também vence depois de 6 meses sem uso. Para uso real, publique o aplicativo.

A chave cifra o acesso de cada pessoa no banco. Guarde-a como um segredo, fora do git e do banco. Subir com outra chave não apaga nada: as conexões aparecem como `reconectar` até a chave certa voltar. Trocar a chave de vez obriga todos a conectar de novo.

## Configuração

A API lê variáveis de ambiente. O arquivo `.env` é só uma ajuda para desenvolver, e a variável do ambiente sempre vence. Nunca suba o `.env`.

| Variável | Obrigatória | Para que serve |
|---|---|---|
| `API_ENDERECO` | Sim | Endereço e porta em que a API escuta, como `127.0.0.1:8080` |
| `API_NIVEL_LOG` | Não | `debug`, `info`, `warn` ou `error`. O padrão é `info` |
| `API_AMBIENTE` | Não | `desenvolvimento` ou `producao`. O padrão é `producao` |
| `API_URL_PUBLICA` | Sim | Endereço da API visto pelo navegador, sem caminho |
| `PORTAL_URL` | Sim | Endereço do portal, para onde a pessoa volta depois do login |
| `BANCO_URL` | Sim | Endereço do PostgreSQL 18 ou mais novo |
| `API_PROXIES` | Em produção | Quantos servidores nossos repassam o pedido até a API e acrescentam o IP no `X-Forwarded-For`. Sem nenhum, `0` |
| `API_LIMITE_LEITURAS` | Não | Pedidos `GET` por minuto que cada conta pode fazer. O padrão é `120` |
| `API_LIMITE_ESCRITAS` | Não | Pedidos que mudam algo (`POST`, `PATCH`, `DELETE`) por minuto, por conta. O padrão é `30` |
| `DISCORD_FALSO` | Não | `true` liga o Discord de mentira. Só funciona em desenvolvimento e em `localhost` |
| `API_EM_CONTAINER` | Não | `true` deixa o Discord e o Google de mentira escutarem em `0.0.0.0`, dentro do container. Só o `compose.yaml` da raiz usa, e ele abre a porta só em `127.0.0.1` |
| `DISCORD_CLIENT_ID` | Sem o Discord de mentira | Identificação do aplicativo no Discord |
| `DISCORD_CLIENT_SECRET` | Sem o Discord de mentira | Segredo do aplicativo |
| `DISCORD_SERVIDOR_ID` | Sem o Discord de mentira | Servidor de que a pessoa precisa ser membro |
| `GOOGLE_FALSO` | Não | `true` liga o Google de mentira. Só funciona em desenvolvimento e em `localhost` |
| `GOOGLE_CONVITES` | Não | `true` oferece a busca de convites. Ligue só depois de o Google aprovar a permissão `calendar.events.readonly`. O Google de mentira sempre a oferece |
| `GOOGLE_CLIENT_ID` | Para o Google de verdade | Identificação do cliente OAuth no Google Cloud |
| `GOOGLE_CLIENT_SECRET` | Para o Google de verdade | Segredo do cliente OAuth |
| `GOOGLE_CHAVE_CREDENCIAIS` | Para o Google de verdade | Chave de 32 bytes em base64 que cifra o acesso de cada pessoa no banco |

Se algo faltar ou estiver errado, a API não sobe e diz qual variável arrumar, sem mostrar o valor.

As três variáveis do Google de verdade vão juntas. Sem nenhuma delas e sem `GOOGLE_FALSO`, a API sobe, avisa no log que a agenda está desligada e responde `estado` `indisponivel`; as rotas que mudam a conexão respondem 503. Com só parte delas, a API não sobe.

`API_URL_PUBLICA` e `PORTAL_URL` precisam ter o mesmo nome de host. Em produção, precisam ser o mesmo endereço `https`: a hospedagem do portal repassa `/v1` para a API, e o endereço cadastrado no Discord é o do portal.

### Bloqueio por tentativas

Dez logins recusados do mesmo IP em 15 minutos bloqueiam novas tentativas dele por 15 minutos. Contam código recusado pelo Discord e pessoa fora da comunidade. Quem já está logado continua usando. Dez códigos de robô errados bloqueiam do mesmo jeito, só para conectar robôs. A contagem fica na memória: reiniciar a API zera.

### Limite de pedidos

Cada conta pode fazer 120 leituras e 30 escritas por minuto, contadas em separado (veja `API_LIMITE_LEITURAS` e `API_LIMITE_ESCRITAS`). O login, que ainda não tem conta, conta pelo IP. Encerrar uma sessão conta por sessão, e sair não tem limite, para ninguém ficar preso na conta. Cada robô conta sozinho, com os mesmos números. Cookies de sessões e credenciais de robôs que não existem contam pelo IP, com o mesmo número das leituras; depois disso, os pedidos com cookie desse IP são recusados sem consultar o banco. Quem passa do limite recebe `429` com o código `muitos_pedidos` e o `Retry-After` em segundos. Toda resposta limitada traz `RateLimit-Limit`, `RateLimit-Remaining` e `RateLimit-Reset`, para o portal saber quanto ainda cabe. O `/healthz` não tem limite.

A contagem também fica na memória de cada processo: com mais de uma cópia da API, cada uma conta a sua parte.

**Antes de publicar**, confira duas coisas:

- **`API_PROXIES` certa.** Com um número menor que o real, todo mundo divide o mesmo limite, e uma pessoa bloqueia as outras.
- **Sem acesso direto à API por fora do portal.** Por ele, dá para inventar o `X-Forwarded-For` e escapar do bloqueio.

## Pastas

| Pasta | O que vai nela |
|---|---|
| `api/` | O contrato OpenAPI e a conferência dele nos testes |
| `cmd/api/` | O começo do programa: lê a configuração e liga as peças |
| `internal/app/` | Monta as rotas a partir da configuração |
| `internal/application/` | Candidaturas: criar, listar, mudar de etapa, anotar e arquivar |
| `internal/auth/` | Login, sessões, robôs conectados e a proteção das rotas |
| `internal/calendar/` | Agenda do FastApply no Google: conexão, preferências, o envio em segundo plano, a conferência dos eventos e a busca de convites |
| `internal/cookie/` | Cookies da sessão e das tentativas de login e de conexão |
| `internal/config/` | Leitura e conferência das variáveis de ambiente |
| `internal/contact/` | Contato com recrutadores: consentimento, limite diário, autorização de envio e histórico |
| `internal/database/` | Conexão, migrações e consultas do PostgreSQL |
| `internal/discord/` | Conversa com o Discord, e o Discord de mentira |
| `internal/google/` | Conversa com o Google, e o Google de mentira |
| `internal/interview/` | Entrevistas: marcar, remarcar, cancelar e consultar por período |
| `internal/docs/` | A página do Swagger e o contrato publicado |
| `internal/problem/` | Formato único de erro, o da RFC 9457 |
| `internal/request/` | O que todo assunto repete: ler o corpo e a consulta, recusar e responder |
| `internal/servidor/` | Servidor HTTP, rotas e registro dos pedidos |

Cada assunto novo ganha a própria pasta em `internal/`, com os testes ao lado do código. Código novo e rotas são em inglês. Campos do JSON e mensagens para as pessoas são em português.

### Mudar o banco

1. Crie uma migração nova em `internal/database/migrations/`, com o próximo número. Nunca mude uma que já está na `main`.
2. Escreva a consulta em `internal/database/queries/*.sql`.
3. Gere o código Go com o [sqlc](https://sqlc.dev/). Os arquivos `.go` dessa pasta são gerados: não mude na mão.

```sh
docker run --rm -v "$(pwd):/src" -w /src sqlc/sqlc:1.31.1 generate
```

### Mudar uma rota

Mude junto o `api/openapi.yaml`. Um teste falha se uma rota ou uma resposta não estiver nele.

## Verificações

Os testes usam um PostgreSQL de verdade: deixe o `docker compose up -d --wait database` da raiz rodando. Cada teste cria e apaga o próprio banco, sem mexer nos seus dados. Para usar outro servidor, defina `TESTE_BANCO_URL`.

Da raiz, `make check-backend` roda todas as verificações abaixo, e `make test-backend` roda só os testes.

Instale o [golangci-lint v2.16.0](https://github.com/golangci/golangci-lint/releases/tag/v2.16.0), a mesma versão usada no GitHub. O detector de corrida exige CGO habilitado e um compilador C. Rode os comandos em `backend/`.

| Comando | Faz |
|---|---|
| `go build ./...` | Compila e confere os tipos |
| `go vet ./...` | Procura erros comuns |
| `golangci-lint run ./...` | Confere erros ignorados e o estilo com gofumpt e goimports |
| `golangci-lint fmt ./...` | Corrige a formatação e organiza os imports |
| `go test -race -cover ./...` | Detecta corridas de dados e mostra a cobertura por pacote |
| `go run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./...` | Procura vulnerabilidades conhecidas |

O GitHub roda as verificações sem alterar arquivos em todo push na `main` e em todo PR que mexe em `backend/` ou no workflow da API.

## Logs

Saem em JSON, uma linha por evento. O registro de cada pedido guarda o modelo da rota, e não o endereço completo, para nenhum dado pessoal ou token parar no log. Login recusado registra só o motivo. Uma falha do Google registra só a operação, o status e o motivo que ele deu, sem endereço, título, empresa nem credencial.
