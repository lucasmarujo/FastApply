// Setup do Gmail no computador da pessoa (card #22).
//
// A pessoa conecta a própria conta uma vez, com permissão só de enviar
// (gmail.send): o FastApply não lê, não apaga e não lista e-mail nenhum.
// O token fica num arquivo local dentro de dados/, que já está no
// .gitignore, com permissão 600, e nunca sobe para a API. Desconectar
// apaga o arquivo e revoga o token no Google.
//
// Uso: node contato/gmail.mjs conectar | status | desconectar
// Precisa de GMAIL_CLIENT_ID e GMAIL_CLIENT_SECRET no .env, de um cliente
// OAuth do tipo aplicativo de computador no Google Cloud da pessoa.

import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
// No Windows o chmod não restringe o arquivo do mesmo jeito; lá quem protege
// é a pasta do usuário. O teste de permissão só roda fora do win32.
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ESCOPO_ENVIO = 'https://www.googleapis.com/auth/gmail.send'
const URL_AUTORIZACAO = 'https://accounts.google.com/o/oauth2/v2/auth'
const URL_TOKEN = 'https://oauth2.googleapis.com/token'
const URL_REVOGAR = 'https://oauth2.googleapis.com/revoke'

export function caminhoToken(env = process.env) {
  return env.GMAIL_TOKEN_PATH ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'dados', 'gmail-token.json')
}

const base64url = (buffer) => Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// PKCE: o código que volta do Google só vale com o verificador que ficou aqui.
export function gerarPkce() {
  const verificador = base64url(randomBytes(32))
  const desafio = base64url(createHash('sha256').update(verificador).digest())
  return { verificador, desafio }
}

export function montarUrlAutorizacao({ clientId, redirectUri, desafio, estado }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: ESCOPO_ENVIO,
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: desafio,
    code_challenge_method: 'S256',
    state: estado,
  })
  return `${URL_AUTORIZACAO}?${params}`
}

async function pedirToken(corpo, fetchImpl) {
  const resposta = await fetchImpl(URL_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(corpo),
  })
  const dados = await resposta.json().catch(() => ({}))
  if (!resposta.ok) throw Object.assign(new Error(`Google recusou o token: ${dados.error ?? resposta.status}`), { status: resposta.status })
  return dados
}

export async function trocarCodigo({ codigo, verificador, clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
  const dados = await pedirToken(
    {
      code: codigo,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verificador,
    },
    fetchImpl,
  )
  if (!dados.refresh_token) throw new Error('Google não devolveu refresh token; desconecte o app na conta e tente de novo')
  return { refreshToken: dados.refresh_token, accessToken: dados.access_token, expiraEm: Date.now() + (dados.expires_in ?? 3600) * 1000 }
}

export function salvarToken(token, caminho = caminhoToken()) {
  mkdirSync(dirname(caminho), { recursive: true })
  writeFileSync(caminho, JSON.stringify(token, null, 2), { mode: 0o600 })
  chmodSync(caminho, 0o600)
}

export function carregarToken(caminho = caminhoToken()) {
  if (!existsSync(caminho)) return null
  try {
    return JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    return null
  }
}

// Devolve um access token válido, renovando com o refresh token se venceu.
// Sem conexão, devolve null: quem chama registra o motivo e não envia.
export async function obterAccessToken({ clientId, clientSecret, caminho = caminhoToken(), fetchImpl = fetch, agora = Date.now() }) {
  const token = carregarToken(caminho)
  if (!token?.refreshToken) return null
  if (token.accessToken && token.expiraEm > agora + 60_000) return token.accessToken
  const dados = await pedirToken(
    { client_id: clientId, client_secret: clientSecret, refresh_token: token.refreshToken, grant_type: 'refresh_token' },
    fetchImpl,
  )
  // Desconectou enquanto o Google respondia: gravar traria o acesso de volta.
  if (carregarToken(caminho)?.refreshToken !== token.refreshToken) return null
  const renovado = {
    refreshToken: dados.refresh_token ?? token.refreshToken,
    accessToken: dados.access_token,
    expiraEm: agora + (dados.expires_in ?? 3600) * 1000,
  }
  salvarToken(renovado, caminho)
  return renovado.accessToken
}

// Desconectar sempre apaga o arquivo. Se o Google não confirmar a revogação,
// quem chama avisa a pessoa para remover o acesso na conta dela.
export async function desconectar({ caminho = caminhoToken(), fetchImpl = fetch } = {}) {
  const token = carregarToken(caminho)
  rmSync(caminho, { force: true })
  if (!token?.refreshToken) return { revogado: true }
  try {
    const resposta = await fetchImpl(URL_REVOGAR, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: token.refreshToken }),
    })
    return { revogado: resposta.ok }
  } catch {
    return { revogado: false }
  }
}

// Sobe um servidor local temporário só para receber o retorno do Google.
// Pedido sem code nem error, tipo favicon, é ignorado sem fechar nada.
export function esperarCodigo(estado, { timeoutMs = 5 * 60_000 } = {}) {
  let resolver, recusar
  const codigoPromise = new Promise((resolve, reject) => {
    resolver = resolve
    recusar = reject
  })
  const servidor = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const codigo = url.searchParams.get('code')
    const erro = url.searchParams.get('error')
    if (!codigo && !erro) {
      res.writeHead(204)
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(codigo ? '<p>Gmail conectado. Pode fechar esta aba e voltar ao terminal.</p>' : '<p>Conexão cancelada. Pode fechar esta aba.</p>')
    clearTimeout(tempoLimite)
    servidor.close()
    if (erro)
      recusar(
        new Error(
          `Google devolveu erro: ${erro}. Sem a autorização nada é enviado. Para tentar de novo: node --env-file-if-exists=.env contato/gmail.mjs conectar`,
        ),
      )
    else if (url.searchParams.get('state') !== estado) recusar(new Error('Retorno com estado diferente do enviado; conexão recusada'))
    else resolver(codigo)
  })
  const tempoLimite = setTimeout(() => {
    servidor.close()
    recusar(new Error('Tempo esgotado esperando a autorização no navegador'))
  }, timeoutMs)
  return new Promise((resolve, reject) => {
    servidor.listen(0, '127.0.0.1', () => {
      const endereco = servidor.address()
      if (!endereco || typeof endereco === 'string') {
        clearTimeout(tempoLimite)
        servidor.close()
        reject(new Error('Não foi possível obter a porta do servidor de autorização'))
        return
      }
      resolve({ porta: endereco.port, codigoPromise })
    })
  })
}

async function conectar(env = process.env) {
  const clientId = env.GMAIL_CLIENT_ID
  const clientSecret = env.GMAIL_CLIENT_SECRET
  if (!clientId || !clientSecret) throw new Error('Falta GMAIL_CLIENT_ID e GMAIL_CLIENT_SECRET no .env')
  const estado = base64url(randomBytes(16))
  const { verificador, desafio } = gerarPkce()
  const { porta, codigoPromise } = await esperarCodigo(estado)
  const redirectUri = `http://127.0.0.1:${porta}`
  console.log('Abra este endereço no navegador e autorize só o envio de e-mail:')
  console.log(montarUrlAutorizacao({ clientId, redirectUri, desafio, estado }))
  const codigo = await codigoPromise
  const token = await trocarCodigo({ codigo, verificador, clientId, clientSecret, redirectUri })
  salvarToken(token)
  console.log('Gmail conectado. O token ficou só neste computador, em dados/gmail-token.json')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arquivoEnv = join(dirname(fileURLToPath(import.meta.url)), '..', '.env')
  if (existsSync(arquivoEnv)) process.loadEnvFile(arquivoEnv)
  const comando = process.argv[2]
  if (comando === 'status') console.log(carregarToken() ? 'Gmail conectado neste computador.' : 'Gmail não conectado. Rode: node contato/gmail.mjs conectar')
  else if (comando === 'desconectar')
    desconectar().then(({ revogado }) =>
      console.log(
        revogado
          ? 'Gmail desconectado e token revogado.'
          : 'Token apagado deste computador, mas o Google não confirmou a revogação. Remova o FastApply em myaccount.google.com/permissions.',
      ),
    )
  else if (comando === 'conectar')
    conectar().catch((e) => {
      console.error(e.message)
      process.exit(1)
    })
  else console.log('Uso: node contato/gmail.mjs conectar | status | desconectar')
}
