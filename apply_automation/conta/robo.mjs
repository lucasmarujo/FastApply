// Liga este robô à conta do FastApply e conversa com a API.
//
// A pessoa gera um código no portal e digita aqui uma vez. A API devolve uma
// credencial só deste robô, que fica num arquivo local dentro de dados/, com
// permissão 600. No portal dá para desconectar o robô a qualquer momento.
//
// Uso: node conta/robo.mjs conectar <código> [nome] | ligar | status

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { carregarToken } from '../contato/gmail.mjs'

const PASTA = join(dirname(fileURLToPath(import.meta.url)), '..')
const URL_PADRAO = 'https://fastapply-three.vercel.app'
const TEMPO_LIMITE_MS = 10_000
const INTERVALO_PULSO_MS = 30_000
const LOCAIS = ['localhost', '127.0.0.1', '[::1]']

export const VERSAO = JSON.parse(readFileSync(join(PASTA, 'package.json'), 'utf8')).version

// O codigo é estável e serve para decidir; a mensagem é para mostrar à pessoa.
export class ErroDaApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem)
    this.name = 'ErroDaApi'
    this.status = status
    this.codigo = codigo
  }
}

export const caminhoCredencial = (env = process.env) => env.FASTAPPLY_CREDENCIAL_PATH ?? join(PASTA, 'dados', 'robo-credencial.json')

export function enderecoDaApi(env = process.env) {
  const url = new URL(env.FASTAPPLY_URL || URL_PADRAO)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAIS.includes(url.hostname))) {
    throw new Error('FASTAPPLY_URL precisa começar com https://')
  }
  return url.origin
}

export function salvarCredencial(dados, caminho = caminhoCredencial()) {
  mkdirSync(dirname(caminho), { recursive: true })
  writeFileSync(caminho, JSON.stringify(dados, null, 2), { mode: 0o600 })
  chmodSync(caminho, 0o600)
}

export function carregarCredencial(caminho = caminhoCredencial()) {
  if (!existsSync(caminho)) return null
  try {
    const dados = JSON.parse(readFileSync(caminho, 'utf8'))
    return dados.credencial && dados.endereco ? dados : null
  } catch {
    return null
  }
}

async function pedir(endereco, caminho, { metodo = 'POST', credencial = '', chave = '', corpo, fetchImpl = fetch }) {
  const headers = { 'Content-Type': 'application/json' }
  if (credencial) headers.Authorization = `Bearer ${credencial}`
  if (chave) headers['Idempotency-Key'] = chave
  const resposta = await fetchImpl(`${endereco}${caminho}`, {
    method: metodo,
    headers,
    body: JSON.stringify(corpo),
    // Um redirecionamento levaria a credencial para outro endereço.
    redirect: 'error',
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  })
  if (resposta.status === 204) return null
  const dados = await resposta.json().catch(() => ({}))
  if (!resposta.ok) throw new ErroDaApi(resposta.status, dados.codigo ?? 'desconhecido', dados.detail ?? `A API respondeu ${resposta.status}`)
  return dados
}

// A credencial só vai para o endereço que a emitiu, mesmo se o .env mudar.
function comCredencial(caminho) {
  const salva = carregarCredencial(caminho)
  if (!salva) throw new Error('Este robô não está conectado. Gere um código no portal e rode: node conta/robo.mjs conectar <código>')
  return salva
}

export async function conectar({ codigo, nome = hostname(), endereco = enderecoDaApi(), caminho = caminhoCredencial(), fetchImpl = fetch }) {
  const { id, credencial } = await pedir(endereco, '/v1/robo/pareamento', { corpo: { codigo, nome: nome.slice(0, 60) }, fetchImpl })
  salvarCredencial({ id, credencial, endereco }, caminho)
  return id
}

export async function enviarPulso({ gmailConectado = carregarToken() !== null, caminho = caminhoCredencial(), fetchImpl = fetch } = {}) {
  const { endereco, credencial } = comCredencial(caminho)
  await pedir(endereco, '/v1/robo/pulso', { credencial, corpo: { versao: VERSAO, gmail_conectado: gmailConectado }, fetchImpl })
}

// Só envie o e-mail se autorizado vier verdadeiro. Guarde a chave antes de chamar:
// se a resposta se perder, a mesma chave devolve a tentativa sem autorizar de novo.
export async function reservarContato({ candidaturaId, chave, caminho = caminhoCredencial(), fetchImpl = fetch }) {
  const { endereco, credencial } = comCredencial(caminho)
  return pedir(endereco, '/v1/robo/contatos', { credencial, chave, corpo: { candidatura_id: candidaturaId }, fetchImpl })
}

export async function registrarResultado({ contatoId, resultado, caminho = caminhoCredencial(), fetchImpl = fetch }) {
  const { endereco, credencial } = comCredencial(caminho)
  return pedir(endereco, `/v1/robo/contatos/${encodeURIComponent(contatoId)}/resultado`, { metodo: 'PUT', credencial, corpo: { resultado }, fetchImpl })
}

// Falha de rede não derruba o robô; credencial recusada, sim, porque só a pessoa resolve.
export async function manterLigado({ pulsar = enviarPulso, esperar, avisar = console.error }) {
  for (;;) {
    try {
      await pulsar()
    } catch (erro) {
      if (!(erro instanceof ErroDaApi) && !['TypeError', 'TimeoutError'].includes(erro.name)) throw erro
      if (erro.status === 401) throw erro
      avisar(`Sem resposta do FastApply, tento de novo em 30 segundos: ${erro.message}`)
    }
    if ((await esperar(INTERVALO_PULSO_MS)) === false) return
  }
}

async function principal(comando = '', codigo = '', ...nome) {
  if (comando === 'conectar' && codigo) {
    await conectar({ codigo, nome: nome.join(' ') || hostname() })
    console.log('Robô conectado. Para ele aparecer online no portal, rode: node conta/robo.mjs ligar')
  } else if (comando === 'ligar') {
    comCredencial(caminhoCredencial())
    console.log('Robô ligado. Aperte Ctrl+C para desligar.')
    await manterLigado({ esperar: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) })
  } else if (comando === 'status') {
    await enviarPulso()
    console.log('Robô conectado à sua conta.')
  } else console.log('Uso: node conta/robo.mjs conectar <código> [nome] | ligar | status')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arquivoEnv = join(PASTA, '.env')
  if (existsSync(arquivoEnv)) process.loadEnvFile(arquivoEnv)
  principal(...process.argv.slice(2)).catch((erro) => {
    console.error(erro.message)
    process.exit(1)
  })
}
