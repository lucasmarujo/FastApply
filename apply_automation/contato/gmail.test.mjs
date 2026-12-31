import assert from 'node:assert/strict'
import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  carregarToken,
  desconectar,
  ESCOPO_ENVIO,
  esperarCodigo,
  gerarPkce,
  montarUrlAutorizacao,
  obterAccessToken,
  salvarToken,
  trocarCodigo,
} from './gmail.mjs'

const caminho = () => join(mkdtempSync(join(tmpdir(), 'gmail-')), 'dados', 'gmail-token.json')
const resposta = (dados) => async () => Response.json(dados)

test('url de autorização pede só o escopo de enviar, com PKCE', () => {
  const { desafio } = gerarPkce()
  const url = new URL(montarUrlAutorizacao({ clientId: 'id', redirectUri: 'http://127.0.0.1:1234', desafio, estado: 'abc' }))
  assert.equal(url.searchParams.get('scope'), ESCOPO_ENVIO)
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(url.searchParams.get('access_type'), 'offline')
})

test('troca de código guarda refresh token e exige que ele venha', async () => {
  const token = await trocarCodigo({
    codigo: 'c',
    verificador: 'v',
    clientId: 'id',
    clientSecret: 's',
    redirectUri: 'http://127.0.0.1:1',
    fetchImpl: resposta({ refresh_token: 'refresh', access_token: 'access', expires_in: 3600 }),
  })
  assert.equal(token.refreshToken, 'refresh')
  await assert.rejects(
    trocarCodigo({
      codigo: 'c',
      verificador: 'v',
      clientId: 'id',
      clientSecret: 's',
      redirectUri: 'x',
      fetchImpl: resposta({ access_token: 'a', expires_in: 1 }),
    }),
    /refresh token/,
  )
})

test('token salva local com permissão 600 e carrega de volta', () => {
  const arquivo = caminho()
  salvarToken({ refreshToken: 'r', accessToken: 'a', expiraEm: 1 }, arquivo)
  if (process.platform !== 'win32') assert.equal(statSync(arquivo).mode & 0o777, 0o600)
  assert.equal(carregarToken(arquivo).refreshToken, 'r')
  assert.equal(carregarToken(join(tmpdir(), 'nao-existe-gmail.json')), null)
})

test('access token válido não renova, vencido renova e salva', async () => {
  const arquivo = caminho()
  salvarToken({ refreshToken: 'r', accessToken: 'valido', expiraEm: Date.now() + 3600_000 }, arquivo)
  assert.equal(
    await obterAccessToken({
      clientId: 'id',
      clientSecret: 's',
      caminho: arquivo,
      fetchImpl: async () => {
        throw new Error('não devia chamar')
      },
    }),
    'valido',
  )
  salvarToken({ refreshToken: 'r', accessToken: 'velho', expiraEm: 0 }, arquivo)
  assert.equal(
    await obterAccessToken({ clientId: 'id', clientSecret: 's', caminho: arquivo, fetchImpl: resposta({ access_token: 'novo', expires_in: 3600 }) }),
    'novo',
  )
  assert.equal(carregarToken(arquivo).accessToken, 'novo')
})

test('sem conexão devolve null e desconectar revoga e apaga', async () => {
  const arquivo = caminho()
  assert.equal(await obterAccessToken({ clientId: 'id', clientSecret: 's', caminho: arquivo }), null)
  salvarToken({ refreshToken: 'r' }, arquivo)
  let revogou = false
  assert.deepEqual(
    await desconectar({
      caminho: arquivo,
      fetchImpl: async () => {
        revogou = true
        return new Response(null, { status: 200 })
      },
    }),
    { revogado: true },
  )
  assert.equal(revogou, true)
  assert.equal(carregarToken(arquivo), null)
})

test('desconectar apaga a credencial mesmo se o Google não confirmar a revogação', async () => {
  for (const fetchImpl of [
    async () => new Response(null, { status: 500 }),
    async () => {
      throw new Error('sem rede')
    },
  ]) {
    const arquivo = caminho()
    salvarToken({ refreshToken: 'r' }, arquivo)
    assert.deepEqual(await desconectar({ caminho: arquivo, fetchImpl }), { revogado: false })
    assert.equal(carregarToken(arquivo), null)
  }
})

test('recusa no navegador não conecta e diz como tentar de novo', async () => {
  const { porta, codigoPromise } = await esperarCodigo('estado', { timeoutMs: 5000 })
  const recusa = assert.rejects(codigoPromise, /access_denied.*gmail\.mjs conectar/)
  await fetch(`http://127.0.0.1:${porta}/?error=access_denied&state=estado`)
  await recusa
})

test('callback ignora pedido sem code e aceita o retorno certo depois', async () => {
  const { porta, codigoPromise } = await esperarCodigo('estado-certo', { timeoutMs: 5000 })
  await fetch(`http://127.0.0.1:${porta}/favicon.ico`)
  await fetch(`http://127.0.0.1:${porta}/?code=abc&state=estado-certo`)
  assert.equal(await codigoPromise, 'abc')
})

test('callback com tempo limite curto recusa sem travar', async () => {
  const { codigoPromise } = await esperarCodigo('x', { timeoutMs: 50 })
  await assert.rejects(codigoPromise, /Tempo esgotado/)
})
