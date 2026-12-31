# Cópia diária do banco

Todo dia, o workflow [Cópia do banco](../.github/workflows/copia-do-banco.yml) copia o banco de produção para um bucket privado no Cloudflare R2 e apaga as cópias com 7 dias ou mais ([ADR-0016](adr/0016-lgpd-exclusao-auditoria-e-backup.md)). Se falhar, ele abre uma issue para quem mantém.

> [!CAUTION]
> **Restaurar traz de volta contas que já foram excluídas.** A lista de contas apagadas ainda não existe: é a segunda parte da [#124](https://github.com/lucasmarujo/FastApply/issues/124). Até lá, depois de restaurar, **apague de novo as contas excluídas desde a data da cópia ANTES de abrir o site**. **Sem essa lista, o site não abre.**

> [!WARNING]
> A cópia tem dados pessoais. O repositório é público: nunca coloque a cópia, a URL do banco ou as chaves em um commit, issue, log ou artifact.

## Ligar a cópia (uma vez só)

### 1. Criar o bucket e o token

1. No painel da Cloudflare, abra **R2** e crie um bucket, como `fastapply-copias`. Não ligue o acesso público nem um domínio.
2. Em **R2 → Manage API Tokens**, crie um token com a permissão **Object Read & Write**, **só para esse bucket**.
3. Guarde o **Access Key ID**, o **Secret Access Key** (só aparece uma vez) e o endereço S3, como `https://<id-da-conta>.r2.cloudflarestorage.com`, sem o nome do bucket no fim.
4. Recomendado: nas configurações do bucket, crie uma **Object lifecycle rule** que apaga o prefixo `copia-diaria/` depois de 7 dias. É uma garantia para quando o workflow não rodar.

### 2. Cadastrar os secrets

1. Em **Settings → Environments**, crie o environment `copia-do-banco`. Em **Deployment branches and tags**, escolha **Selected branches and tags** e adicione só a `main`. Sem essa regra, quem pode criar uma branch no repositório consegue ler os secrets.
2. Cadastre os secrets **dentro dele**, ou com `gh secret set NOME --env copia-do-banco` (ele pede o valor sem mostrar):

| Secret | Valor |
|---|---|
| `COPIA_BANCO_URL` | Endereço **público** do banco no Railway (`DATABASE_PUBLIC_URL`), com `?sslmode=require` no fim |
| `R2_ENDPOINT` | O endereço S3 do passo 1 |
| `R2_BUCKET` | O nome do bucket |
| `R2_ACCESS_KEY_ID` | Access Key ID do token |
| `R2_SECRET_ACCESS_KEY` | Secret Access Key do token |

A URL do banco precisa ter o formato `postgres://usuario:senha@host:porta/banco`, e o único parâmetro aceito é o `sslmode`. Se a senha tiver `%`, `@`, `:`, `/`, `?` ou `#`, escreva o código dele, como `%25` no lugar de `%` e `%40` no lugar de `@`.

### 3. Rodar a primeira cópia à mão

Em **Actions → Cópia do banco → Run workflow**, ou `gh workflow run copia-do-banco.yml`. No fim, o log diz o nome e o tamanho da cópia. Confira que o arquivo está no bucket, em `copia-diaria/`, e faça o teste de restauração abaixo.

Duas regras do GitHub:

- O `schedule` só roda pelo workflow que está na **`main`**. Antes do merge, não há cópia diária.
- Em repositório parado por **60 dias**, o GitHub **desliga as agendas**. Para religar, abra o workflow em **Actions** e clique em **Enable workflow**. Sem execução, também não há aviso nem limpeza.

## Restaurar

Precisa do Docker e de um terminal bash (no Windows, o Git Bash). Para subir a API, também do [Go](https://go.dev/dl/).

### 1. Baixar a cópia

No painel do R2, abra o bucket e baixe o arquivo mais recente de `copia-diaria/`. Guarde **fora** da pasta do repositório.

### 2. Criar um banco vazio

```sh
docker run -d --name fastapply-restauracao -e POSTGRES_PASSWORD=teste -p 127.0.0.1:5433:5432 postgres:18-alpine
```

No Linux sem o Docker Desktop, troque `127.0.0.1` por `172.17.0.1`, aqui e nos endereços abaixo.

### 3. Restaurar

O script roda o `pg_restore` num container, e de dentro dele a sua máquina se chama `host.docker.internal` (no Linux sem o Docker Desktop, `172.17.0.1`):

```sh
BANCO_DESTINO_URL='postgres://postgres:teste@host.docker.internal:5433/postgres' \
  bash scripts/banco/restaurar.sh ~/Downloads/fastapply-AAAAMMDDTHHMMSSZ.dump
```

O script só aceita um banco **vazio**, restaura numa transação só e para no primeiro erro: ou volta tudo, ou nada.

### 4. Subir a API e conferir

Com o `backend/.env` criado como em [`backend/README.md`](../backend/README.md#rodar), com o Discord e o Google **de mentira**. Nunca use credenciais de verdade neste teste: a API mexeria nas agendas das pessoas.

```sh
cd backend
BANCO_URL='postgres://postgres:teste@localhost:5433/postgres' go run ./cmd/api
```

Em outro terminal, confira a API e os dados:

```sh
curl http://localhost:8080/healthz
docker exec fastapply-restauracao psql -U postgres -c 'select (select count(*) from account) as contas, (select count(*) from application) as candidaturas, (select count(*) from interview) as entrevistas'
```

A resposta da API é `{"status":"ok"}`, e as contagens precisam fazer sentido para o dia da cópia.

No fim, apague o banco de teste e o arquivo baixado:

```sh
docker rm -f -v fastapply-restauracao
rm ~/Downloads/fastapply-*.dump
```

## Restaurar em produção

1. **Feche o site** e pare a API.
2. Em **Actions → Cópia do banco**, escolha **Disable workflow**, para a limpeza não apagar nada enquanto você resolve. Se o R2 tiver a regra de expiração, desligue-a também.
3. Baixe a cópia certa. Se os dados foram estragados, é a última **anterior ao problema**, e não a mais recente.
4. No Railway, crie um banco PostgreSQL 18 **novo e vazio**. Não apague o antigo.
5. Restaure o banco novo pelo endereço público dele, com `?sslmode=require`. Assim a senha não fica no histórico do terminal:

   ```sh
   read -rs BANCO_DESTINO_URL && export BANCO_DESTINO_URL   # cole a URL e aperte Enter
   bash scripts/banco/restaurar.sh ~/Downloads/fastapply-AAAAMMDDTHHMMSSZ.dump
   unset BANCO_DESTINO_URL
   ```

6. **Apague de novo as contas excluídas desde a data da cópia.** Sem a lista delas, pare aqui: o site não abre.
7. Aponte o `BANCO_URL` da API para o banco novo, suba, confira e só então abra o site.
8. Troque o secret `COPIA_BANCO_URL` para o banco novo e ligue de novo o workflow e a regra de expiração.

## Quando a cópia falha

O workflow abre a issue **A cópia diária do banco falhou**, ou comenta nela se já estiver aberta. O log da execução mostra o motivo sem o endereço do banco. Corrija, rode o workflow à mão e feche a issue.

Não deixe para depois: a limpeza continua mesmo com a cópia falhando, então **depois de 7 dias sem cópia nova não sobra nenhuma**.

Para rodar a cópia da sua máquina, defina as mesmas variáveis dos secrets e rode `bash scripts/banco/copiar.sh`. Precisa também da [AWS CLI](https://aws.amazon.com/cli/) e do `date` do GNU (o do Linux e o do Git Bash servem; o do macOS não).
