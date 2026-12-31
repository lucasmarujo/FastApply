#!/usr/bin/env bash
# Restaura uma cópia num banco vazio. Guia: docs/copia-do-banco.md
# Uso: BANCO_DESTINO_URL=postgres://... bash scripts/banco/restaurar.sh copia.dump
set -euo pipefail
. "$(dirname "$0")/comum.sh"

copia=${1:?informe o arquivo da cópia}
[[ -s $copia ]] || falhar 'o arquivo da cópia não existe ou está vazio'
usar_url "${BANCO_DESTINO_URL:?falta a variável}" BANCO_DESTINO_URL

umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
docker pull -q "$imagem" >/dev/null

# Conta tabelas, visões, sequências, funções, tipos e schemas que não vêm com o PostgreSQL.
objetos=$(no_postgres psql -XtAq -v ON_ERROR_STOP=1 2>"$tmp/erros" <<'SQL'
with meus as (
  select oid, nspname from pg_namespace
  where nspname !~ '^pg_' and nspname <> 'information_schema'
)
select (select count(*) from pg_class where relnamespace in (select oid from meus))
     + (select count(*) from pg_proc where pronamespace in (select oid from meus))
     + (select count(*) from pg_type where typnamespace in (select oid from meus))
     + (select count(*) from meus where nspname <> 'public');
SQL
) || falhar "não consegui olhar o banco de destino: $(motivo "$tmp/erros")"
[[ ${objetos%$'\r'} == 0 ]] || falhar 'o banco de destino não está vazio. Nada foi mudado'

no_postgres sh -c 'exec pg_restore --single-transaction --exit-on-error --no-owner --no-privileges -d "$PGDATABASE"' \
  <"$copia" 2>"$tmp/erros" || falhar "a restauração falhou e foi desfeita: $(motivo "$tmp/erros")"

echo 'restauração concluída'
echo 'ATENÇÃO: apague de novo as contas excluídas desde a cópia ANTES de abrir o site.'
