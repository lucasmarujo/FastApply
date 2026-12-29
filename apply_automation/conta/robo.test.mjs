import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  carregarCredencial,
  conectar,
  enderecoDaApi,
  enviarPulso,
  ErroDaApi,
  manterLigado,
  registrarResultado,
  reservarContato,
  salvarCredencial,
  VERSAO,
} from './robo.mjs'

const ENDERECO = 'https://fastapply.test'
const novoCaminho = () => join(mkdtempSync(join(tmpdir(), 'robo-')), 'dados', 'robo-credencial.json')

function api(...respostas) {
  const pedidos = []
  const fetchImpl = async (url, opcoes) => {
    pedidos.push({ url, metodo: opcoes.method, headers: opcoes.headers, redirect: opcoes.redirect, corpo: JSON.parse(opcoes.body) })
    const { status, corpo } = respostas.shift()
    return corpo === undefined ? new Response(null, { status }) : Response.json(corpo, { status })
  }
  return { pedidos, fetchImpl }
}

function conectado() {
  const caminho = novoCaminho()
  salvarCredencial({ id: 'r1', credencial: 'fa_robo_teste', endereco: ENDERECO }, caminho)
  return caminho
}

test('conectar troca o código e guarda a credencial só neste computador', async () => {
  const caminho = novoCaminho()
  const { pedidos, fetchImpl } = api({ status: 201, corpo: { id: 'r1', credencial: 'fa_robo_teste' } })
  assert.equal(await conectar({ codigo: 'K7QMR2XD', nome: 'n'.repeat(80), endereco: ENDERECO, caminho, fetchImpl }), 'r1')
  assert.equal(pedidos[0].url, `${ENDERECO}/v1/robo/pareamento`)
  assert.deepEqual(pedidos[0].corpo, { codigo: 'K7QMR2XD', nome: 'n'.repeat(60) })
  assert.equal(pedidos[0].headers.Authorization, undefined)
  assert.deepEqual(carregarCredencial(caminho), { id: 'r1', credencial: 'fa_robo_teste', endereco: ENDERECO })
  if (process.platform !== 'win32') assert.equal(statSync(caminho).mode & 0o777, 0o600)
})

test('código recusado mostra o motivo e não guarda nada', async () => {
  const caminho = novoCaminho()
  const { fetchImpl } = api({ status: 422, corpo: { codigo: 'codigo_recusado', detail: 'Este código venceu.' } })
  await assert.rejects(conectar({ codigo: 'K7QMR2XD', endereco: ENDERECO, caminho, fetchImpl }), { codigo: 'codigo_recusado', message: 'Este código venceu.' })
  assert.equal(existsSync(caminho), false)
})

test('pulso manda a versão e se o Gmail está conectado, sem seguir redirecionamento', async () => {
  const { pedidos, fetchImpl } = api({ status: 204 })
  await enviarPulso({ gmailConectado: true, caminho: conectado(), fetchImpl })
  assert.equal(pedidos[0].url, `${ENDERECO}/v1/robo/pulso`)
  assert.equal(pedidos[0].headers.Authorization, 'Bearer fa_robo_teste')
  assert.equal(pedidos[0].redirect, 'error')
  assert.deepEqual(pedidos[0].corpo, { versao: VERSAO, gmail_conectado: true })
})

test('reserva e resultado seguem o contrato da API', async () => {
  const caminho = conectado()
  const { pedidos, fetchImpl } = api(
    { status: 201, corpo: { id: 'c1', autorizado: true } },
    { status: 409, corpo: { codigo: 'teto_diario', detail: 'O limite de contatos de hoje foi atingido.' } },
    { status: 200, corpo: { id: 'c1', situacao: 'enviado', autorizado: false } },
  )
  assert.equal((await reservarContato({ candidaturaId: 'a1', chave: 'k1', caminho, fetchImpl })).autorizado, true)
  assert.equal(pedidos[0].headers['Idempotency-Key'], 'k1')
  assert.deepEqual(pedidos[0].corpo, { candidatura_id: 'a1' })
  await assert.rejects(reservarContato({ candidaturaId: 'a2', chave: 'k2', caminho, fetchImpl }), { status: 409, codigo: 'teto_diario' })
  await registrarResultado({ contatoId: 'c1', resultado: 'enviado', caminho, fetchImpl })
  assert.equal(pedidos[2].metodo, 'PUT')
  assert.equal(pedidos[2].url, `${ENDERECO}/v1/robo/contatos/c1/resultado`)
})

test('sem conexão nenhum pedido sai', async () => {
  const { pedidos, fetchImpl } = api()
  await assert.rejects(enviarPulso({ gmailConectado: false, caminho: novoCaminho(), fetchImpl }), /não está conectado/)
  assert.equal(pedidos.length, 0)
})

test('a credencial só viaja com https, menos no próprio computador', () => {
  assert.equal(enderecoDaApi({}), 'https://fastapply-three.vercel.app')
  assert.equal(enderecoDaApi({ FASTAPPLY_URL: 'http://localhost:8080/' }), 'http://localhost:8080')
  assert.throws(() => enderecoDaApi({ FASTAPPLY_URL: 'http://fastapply.test' }), /https/)
})

test('ligado insiste quando a rede cai e para quando o robô foi desconectado', async () => {
  const falhas = [new TypeError('fetch failed'), new ErroDaApi(500, 'erro_interno', 'x'), null, new ErroDaApi(401, 'robo_nao_pareado', 'Robô desconectado')]
  const avisos = []
  const esperas = []
  await assert.rejects(
    manterLigado({
      pulsar: async () => {
        const falha = falhas.shift()
        if (falha) throw falha
      },
      esperar: async (ms) => esperas.push(ms),
      avisar: (texto) => avisos.push(texto),
    }),
    /Robô desconectado/,
  )
  assert.equal(avisos.length, 2)
  assert.deepEqual(esperas, [30_000, 30_000, 30_000])
})
