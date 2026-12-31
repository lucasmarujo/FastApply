# shellcheck shell=bash
# Usado por copiar.sh e restaurar.sh. Nada aqui mostra a URL, o host ou dado do banco.
imagem=postgres:18-alpine

falhar() {
  echo "erro: $*" >&2
  exit 1
}

decodificar() {
  local v=${1//\\/\\\\}
  printf '%b' "${v//%/\\x}"
}

# Separa a URL em variáveis PG*, para a senha e o host nunca virarem argumento de um comando.
usar_url() {
  local formato='^postgres(ql)?://([^:/?#@]+):([^/?#@]+)@([^:/?#@]+)(:([0-9]+))?/([^/?#]+)(\?sslmode=([a-z-]+))?$'
  [[ $1 =~ $formato ]] ||
    falhar "$2 inválida. Use postgres://usuario:senha@host:porta/banco, com ?sslmode=... se precisar"
  PGUSER=$(decodificar "${BASH_REMATCH[2]}")
  PGPASSWORD=$(decodificar "${BASH_REMATCH[3]}")
  PGHOST=${BASH_REMATCH[4]}
  PGPORT=${BASH_REMATCH[6]:-5432}
  PGDATABASE=$(decodificar "${BASH_REMATCH[7]}")
  PGSSLMODE=${BASH_REMATCH[9]:-prefer}
  PGCONNECT_TIMEOUT=30
  export PGUSER PGPASSWORD PGHOST PGPORT PGDATABASE PGSSLMODE PGCONNECT_TIMEOUT
}

no_postgres() {
  docker run --rm -i -e PGUSER -e PGPASSWORD -e PGHOST -e PGPORT -e PGDATABASE -e PGSSLMODE \
    -e PGCONNECT_TIMEOUT "$imagem" "$@"
}

# A saída do PostgreSQL pode ter host, usuário e até linhas de tabela: só sai o motivo.
motivo() {
  if grep -q 'password authentication failed' "$1"; then
    echo 'usuário ou senha recusados'
  elif grep -qE 'could not translate host name|Connection refused|timeout expired|timed out|Network is unreachable' "$1"; then
    echo 'não foi possível chegar ao servidor'
  elif grep -q 'server version mismatch' "$1"; then
    echo 'o servidor é mais novo que o pg_dump'
  elif grep -qE 'database .* does not exist' "$1"; then
    echo 'o banco não existe'
  elif grep -qE 'input file|could not read|unexpected end of file|could not uncompress' "$1"; then
    echo 'o arquivo da cópia está cortado ou não é uma cópia'
  elif grep -q 'SSL' "$1"; then
    echo 'falha de SSL: confira o sslmode'
  else
    echo 'motivo omitido para não expor dados'
  fi
}
