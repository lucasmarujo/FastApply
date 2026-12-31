#!/usr/bin/env bash
# Apaga as cópias vencidas, copia o banco e envia para o R2. Guia: docs/copia-do-banco.md
# Variáveis: COPIA_BANCO_URL, R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
set -euo pipefail
set -f
. "$(dirname "$0")/comum.sh"

: "${R2_ENDPOINT:?falta a variável}" "${R2_BUCKET:?falta a variável}"
# Com uma pasta no nome, a cópia iria para fora do prefixo, onde a limpeza não chega.
[[ $R2_BUCKET != */* ]] || falhar 'R2_BUCKET é só o nome do bucket, sem /'
export AWS_ACCESS_KEY_ID="${R2_ACCESS_KEY_ID:?falta a variável}"
export AWS_SECRET_ACCESS_KEY="${R2_SECRET_ACCESS_KEY:?falta a variável}"
export AWS_DEFAULT_REGION=auto
# O R2 não aceita todas as somas de verificação que a aws CLI nova manda por padrão.
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

prefixo=copia-diaria/
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

r2() {
  aws --endpoint-url "$R2_ENDPOINT" "$@" 2>"$tmp/erros-r2" || {
    grep -oE 'An error occurred \([A-Za-z0-9]+\)|Could not connect|AWS_[A-Z_]+' "$tmp/erros-r2" >&2 || true
    return 1
  }
}

# Vale a data do nome. Rodando todo dia, sobram as cópias de hoje e dos 6 dias anteriores.
limpar() {
  local limite chaves chave
  limite=$(date -u -d '7 days ago' +%Y%m%d) || return 1
  chaves=$(r2 s3api list-objects-v2 --bucket "$R2_BUCKET" --prefix "$prefixo" \
    --query 'Contents[].Key' --output text) || return 1
  for chave in ${chaves//$'\r'/}; do
    [[ $chave =~ ^${prefixo}fastapply-([0-9]{8})T[0-9]{6}Z\.dump$ ]] || continue
    ((BASH_REMATCH[1] <= limite)) || continue
    r2 s3api delete-object --bucket "$R2_BUCKET" --key "$chave" >/dev/null || return 1
    echo "apagada: $chave"
  done
}

# Antes da cópia, para o prazo valer mesmo quando a cópia falha.
limpeza=ok
limpar || limpeza=falhou

usar_url "${COPIA_BANCO_URL:?falta a variável}" COPIA_BANCO_URL
docker pull -q "$imagem" >/dev/null

nome="fastapply-$(date -u +%Y%m%dT%H%M%SZ).dump"
arquivo="$tmp/$nome"
no_postgres pg_dump -Fc </dev/null >"$arquivo" 2>"$tmp/erros" ||
  falhar "o pg_dump falhou: $(motivo "$tmp/erros")"
[[ -s $arquivo ]] || falhar 'a cópia saiu vazia'
# Lê a cópia inteira; o --list leria só o índice.
no_postgres pg_restore -f /dev/null <"$arquivo" >/dev/null 2>&1 || falhar 'a cópia não abre no pg_restore'

tamanho=$(($(wc -c <"$arquivo")))
r2 s3 cp "$arquivo" "s3://$R2_BUCKET/$prefixo$nome" --only-show-errors >/dev/null ||
  falhar 'o envio para o R2 falhou'
enviado=$(r2 s3api head-object --bucket "$R2_BUCKET" --key "$prefixo$nome" \
  --query ContentLength --output text) || falhar 'não achei a cópia no R2 depois do envio'
[[ ${enviado%$'\r'} == "$tamanho" ]] || falhar 'o tamanho no R2 não bate com o da cópia'
echo "cópia enviada: $prefixo$nome ($tamanho bytes)"

[[ $limpeza == ok ]] || falhar 'a cópia foi enviada, mas a limpeza das antigas falhou'
