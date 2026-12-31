import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { salvarCredencial } from '../conta/robo.mjs'
import { carregarToken, salvarToken } from './gmail.mjs'
import { conferirTexto, contatarRecrutador, decidirContato, enviarContato } from './recrutador.mjs'

const vaga = { cargo: 'Backend Engineer', empresa: 'N26' }
const pdf = Buffer.from('%PDF-fake')
const corpus = 'Go, AWS, Pix, 2 anos de experiência'
const textoBom =
  'Olá, candidatei-me à vaga de Backend Engineer na N26. Tenho experiência com Go e AWS em pagamentos e acredito combinar com o time. Segue meu currículo em anexo. Obrigado pela atenção.'

test('sem contato publicado, não envia', () => {
  assert.deepEqual(decidirContato({ emailRecrutador: null, enviadosHoje: 0, tetoDiario: 10 }), {
    enviar: false,
    motivo: 'sem_contato_publicado',
  })
})

test('já contatado, teto do dia e teto não configurado barram o envio', () => {
  assert.equal(decidirContato({ emailRecrutador: 'a@b.com', jaContatado: true, enviadosHoje: 0, tetoDiario: 10 }).motivo, 'ja_contatado')
  assert.equal(decidirContato({ emailRecrutador: 'a@b.com', enviadosHoje: 10, tetoDiario: 10 }).motivo, 'teto_diario')
  assert.equal(decidirContato({ emailRecrutador: 'a@b.com', enviadosHoje: 0 }).motivo, 'sem_teto_configurado')
})

test('texto com emoji ou gíria é reprovado, Europa não é gíria', () => {
  assert.equal(conferirTexto({ texto: `${textoBom} 🚀`, ...vaga, corpus }).ok, false)
  assert.equal(conferirTexto({ texto: `Eae, ${textoBom}`, ...vaga, corpus }).ok, false)
  assert.equal(conferirTexto({ texto: `${textoBom} Quero trabalhar na Europa.`, ...vaga, corpus }).ok, true)
})

test('número fora do currículo é reprovado', () => {
  const texto = textoBom.replace('experiência', '10 anos de experiência')
  const conferencia = conferirTexto({ texto, ...vaga, corpus })
  assert.equal(conferencia.ok, false)
  assert.ok(conferencia.problemas.includes('numero_fora_do_curriculo'))
})

// Tudo passa por um fetch falso: token do Google, API do FastApply e Gmail.
// Cada rota aceita um status, um objeto de erro para lançar ou nada (sucesso).
/** @param {Record<string, any>} [opcoes] token e falha por rota */
function ambiente({ token = { refreshToken: 'refresh-secreto', accessToken: 'token-secreto', expiraEm: Date.now() + 3600_000 }, ...falhas } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'envio-'))
  const tokenEm = join(pasta, 'gmail-token.json')
  const credencialEm = join(pasta, 'robo-credencial.json')
  if (token) salvarToken(token, tokenEm)
  salvarCredencial({ id: 'r1', credencial: 'fa_robo_teste', endereco: 'https://fastapply.test' }, credencialEm)
  const pedidos = []
  const usadas = new Set()
  const falhar = (falha) => {
    if (falha instanceof Error) throw falha
    return Response.json({ error: 'invalid_grant', codigo: 'teto_diario', detail: 'x' }, { status: falha })
  }
  const fetchImpl = async (url, opcoes) => {
    const rota = url.includes('oauth2') ? 'google' : url.includes('gmail') ? 'gmail' : url.endsWith('/resultado') ? 'registro' : 'reserva'
    pedidos.push({ rota, url, headers: opcoes.headers, corpo: String(opcoes.body) })
    if (falhas[rota]) return falhar(falhas[rota])
    if (rota === 'google') return Response.json({ access_token: 'token-novo', expires_in: 3600 })
    if (rota === 'gmail') return Response.json({ id: 'msg-1' })
    const chave = opcoes.headers['Idempotency-Key']
    const nova = !usadas.has(chave)
    usadas.add(chave)
    return Response.json({ id: 'c1', situacao: 'reservado', autorizado: rota === 'reserva' && nova }, { status: nova ? 201 : 200 })
  }
  const dados = {
    candidaturaId: 'a1',
    chave: 'k1',
    para: 'maria.silva@acme.example',
    cargo: 'Programação Sênior',
    empresa: 'Acme',
    texto: 'Olá, segue meu currículo.\nAtenção: João.',
    pdf,
    env: { GMAIL_CLIENT_ID: 'id', GMAIL_CLIENT_SECRET: 's' },
    tokenEm,
    credencialEm,
    fetchImpl,
  }
  const rotas = () => pedidos.map((p) => p.rota)
  const registrado = () => JSON.parse(pedidos.find((p) => p.rota === 'registro').corpo).resultado
  return { dados, pedidos, rotas, registrado, tokenEm }
}

const erroDeRede = (code) => new TypeError('fetch failed', { cause: { code } })

test('tentativa autorizada manda uma única mensagem, com acentos e o PDF certo, e registra', async () => {
  const { dados, pedidos, rotas, registrado } = ambiente()
  const resultado = await enviarContato(dados)
  assert.deepEqual(resultado, { enviado: true, motivo: null, id: 'msg-1', contatoId: 'c1', resultado: 'enviado', registrado: true })
  assert.deepEqual(rotas(), ['reserva', 'gmail', 'registro'])
  assert.equal(registrado(), 'enviado')

  const mime = Buffer.from(JSON.parse(pedidos[1].corpo).raw, 'base64url').toString('utf8')
  const assunto = [...mime.split('MIME-Version')[0].matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((m) => Buffer.from(m[1], 'base64'))
  assert.equal(Buffer.concat(assunto).toString('utf8'), 'Candidatura: Programação Sênior na Acme')
  const partes = mime.split('--fastapply-boundary')
  const conteudo = (parte) => Buffer.from(parte.split('\r\n\r\n')[1], 'base64')
  assert.match(partes[1], /charset="UTF-8"/)
  assert.equal(conteudo(partes[1]).toString('utf8'), 'Olá, segue meu currículo.\r\nAtenção: João.')
  assert.match(partes[2], /application\/pdf; name="curriculo\.pdf"/)
  assert.deepEqual(conteudo(partes[2]), pdf)

  // Nada da mensagem nem do token vai para a API.
  for (const pedido of pedidos.filter((p) => p.rota !== 'gmail'))
    assert.doesNotMatch(JSON.stringify(pedido), /secreto|maria\.silva|Atenção|PDF-fake|Programação/)
})

test('sem PDF, sem destinatário válido ou sem Gmail, não reserva nem envia', async () => {
  /** @type {Array<[object, string]>} */
  const casos = [
    [{ pdf: null }, 'pdf_ausente'],
    [{ pdf: Buffer.alloc(0) }, 'pdf_ausente'],
    [{ para: 'a@acme.example,b@acme.example' }, 'destinatario_invalido'],
    [{ texto: ' ' }, 'mensagem_incompleta'],
  ]
  for (const [mudanca, motivo] of casos) {
    const { dados, pedidos } = ambiente()
    assert.equal((await enviarContato({ ...dados, ...mudanca })).motivo, motivo)
    assert.equal(pedidos.length, 0)
  }
  const semToken = ambiente({ token: null })
  const resultado = await enviarContato(semToken.dados)
  assert.equal(resultado.motivo, 'gmail_desconectado')
  assert.match(resultado.orientacao, /gmail\.mjs conectar/)
  assert.equal(semToken.pedidos.length, 0)
})

test('acesso revogado (invalid_grant) impede antes de reservar e diz como reconectar', async () => {
  const vencido = { refreshToken: 'refresh-secreto', accessToken: 'velho', expiraEm: 0 }
  for (const status of [400, 401, 403]) {
    const { dados, rotas } = ambiente({ token: vencido, google: status })
    const resultado = await enviarContato(dados)
    assert.equal(resultado.motivo, 'gmail_reconectar')
    assert.match(resultado.orientacao, /gmail\.mjs conectar/)
    assert.deepEqual(rotas(), ['google'])
  }
  const fora = ambiente({ token: vencido, google: 503 })
  assert.equal((await enviarContato(fora.dados)).motivo, 'gmail_indisponivel')
  assert.deepEqual(fora.rotas(), ['google'])
})

test('401 e 403 no envio registram falha_confirmada e forçam renovar o token', async () => {
  for (const status of [401, 403]) {
    const { dados, registrado, tokenEm } = ambiente({ gmail: status })
    const resultado = await enviarContato(dados)
    assert.equal(resultado.motivo, 'gmail_reconectar')
    assert.match(resultado.orientacao, /gmail\.mjs conectar/)
    assert.equal(registrado(), 'falha_confirmada')
    assert.equal(carregarToken(tokenEm).expiraEm, 0)
  }
})

test('403 por limite do Google não manda reconectar', async () => {
  const { dados, registrado } = ambiente()
  const fetchImpl = async (url, opcoes) => {
    const resposta = await dados.fetchImpl(url, opcoes)
    return url.includes('gmail') ? Response.json({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, { status: 403 }) : resposta
  }
  const resultado = await enviarContato({ ...dados, fetchImpl })
  assert.equal(resultado.motivo, 'gmail_403')
  assert.equal(resultado.orientacao, undefined)
  assert.equal(registrado(), 'falha_confirmada')
})

test('desconectar no meio do caminho não traz o token de volta', async () => {
  const vencido = { refreshToken: 'refresh-secreto', accessToken: 'velho', expiraEm: 0 }
  /** @type {Array<[string, Record<string, any>, string]>} */
  const casos = [
    ['oauth2', { token: vencido }, 'gmail_desconectado'],
    ['gmail', { gmail: 401 }, 'gmail_reconectar'],
  ]
  for (const [rota, opcoes, motivo] of casos) {
    const { dados, tokenEm } = ambiente(opcoes)
    const fetchImpl = async (url, pedido) => {
      if (url.includes(rota)) rmSync(tokenEm)
      return dados.fetchImpl(url, pedido)
    }
    assert.equal((await enviarContato({ ...dados, fetchImpl })).motivo, motivo)
    assert.equal(carregarToken(tokenEm), null)
  }
})

test('robô fora da conta não chama ninguém', async () => {
  const { dados, pedidos } = ambiente()
  assert.deepEqual(await enviarContato({ ...dados, credencialEm: `${dados.credencialEm}.nao-existe` }), { enviado: false, motivo: 'robo_desconectado' })
  assert.equal(pedidos.length, 0)
})

test('cada falha do Gmail vira o estado certo, com uma só chamada de envio', async () => {
  for (const [gmail, esperado] of [
    [new TypeError('fetch failed'), 'desconhecido'],
    [erroDeRede('ECONNRESET'), 'desconhecido'],
    [new DOMException('x', 'TimeoutError'), 'desconhecido'],
    [500, 'desconhecido'],
    [503, 'desconhecido'],
    [408, 'desconhecido'],
    [erroDeRede('ENOTFOUND'), 'nao_enviado'],
    [erroDeRede('ECONNREFUSED'), 'nao_enviado'],
    [400, 'falha_confirmada'],
    [429, 'falha_confirmada'],
  ]) {
    const { dados, rotas, registrado } = ambiente({ gmail })
    const resultado = await enviarContato(dados)
    assert.equal(resultado.enviado, false)
    assert.equal(resultado.resultado, esperado, String(gmail))
    assert.equal(registrado(), esperado)
    assert.deepEqual(rotas(), ['reserva', 'gmail', 'registro'])
  }
})

test('repetir a chave não envia de novo', async () => {
  const { dados, rotas } = ambiente()
  await enviarContato(dados)
  const repetida = await enviarContato(dados)
  assert.equal(repetida.enviado, false)
  assert.equal(repetida.motivo, 'nao_autorizado')
  assert.equal(rotas().filter((r) => r === 'gmail').length, 1)
})

test('API que recusa ou não responde a reserva impede o envio', async () => {
  for (const [reserva, motivo] of [
    [409, 'teto_diario'],
    [new TypeError('fetch failed'), 'api_indisponivel'],
  ]) {
    const { dados, rotas } = ambiente({ reserva })
    assert.deepEqual(await enviarContato(dados), { enviado: false, motivo })
    assert.deepEqual(rotas(), ['reserva'])
  }
})

test('enviou mas o registro falhou: devolve enviado, sem registro e sem reenvio', async () => {
  const { dados, rotas } = ambiente({ registro: new TypeError('fetch failed') })
  const resultado = await enviarContato(dados)
  assert.equal(resultado.enviado, true)
  assert.equal(resultado.registrado, false)
  assert.equal(resultado.contatoId, 'c1')
  assert.deepEqual(rotas(), ['reserva', 'gmail', 'registro'])
})

const fluxo = (dados, mudancas) =>
  contatarRecrutador({
    ...dados,
    vaga,
    emailRecrutador: 'recrutadora@n26.example',
    tetoDiario: 10,
    curriculoTexto: corpus,
    gerarTexto: async () => textoBom,
    ...mudancas,
  })

test('fluxo completo só envia com a autorização da API', async () => {
  const feliz = ambiente()
  assert.equal((await fluxo(feliz.dados)).enviado, true)
  assert.deepEqual(feliz.rotas(), ['reserva', 'gmail', 'registro'])

  const negado = ambiente({ reserva: 409 })
  assert.equal((await fluxo(negado.dados, { pedirPermissao: async () => ({ permitido: true }) })).enviado, false)
  assert.deepEqual(negado.rotas(), ['reserva'])

  const semPdf = ambiente()
  assert.deepEqual(await fluxo(semPdf.dados, { pdf: null }), { enviado: false, motivo: 'pdf_ausente' })
  assert.equal(semPdf.pedidos.length, 0)
})
