// Contato com o recrutador por e-mail (card #22).
//
// O e-mail sai da conta da própria pessoa, pelo agent local, usando a API do
// Gmail com permissão só de enviar. O token fica no computador dela e nunca
// sobe para a API do FastApply, e nada sai sem a autorização dela. O texto é
// escrito pela IA local e só sai se passar na conferência abaixo, que
// reaproveita a validação do camaleão para barrar número e termo vigiado
// fora do currículo e dos fatos.

import { carregarCredencial, ErroDaApi, registrarResultado, reservarContato } from '../conta/robo.mjs'
import { numeros, vigiadasInventadas } from '../curriculo/camaleao.mjs'
import { caminhoToken, carregarToken, obterAccessToken, salvarToken } from './gmail.mjs'

const URL_ENVIO = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
const TEMPO_LIMITE_ENVIO_MS = 30_000
// Erros de conexão em que nenhum byte chegou a sair; qualquer outro é incerto.
const NADA_SAIU = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']
// Recusas 403 que reconectar não resolve: limite do Google ou Gmail API desligada no projeto.
const NAO_E_ACESSO = ['rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded', 'accessNotConfigured']
const COMO_RECONECTAR = 'Reconecte o Gmail e confira GMAIL_CLIENT_ID e GMAIL_CLIENT_SECRET no .env: node --env-file-if-exists=.env contato/gmail.mjs conectar'

// Vírgula e afins ficam de fora: no cabeçalho To eles criariam um segundo destinatário.
const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/
const EMOJI_RE = /\p{Extended_Pictographic}/u
const GIRIAS = ['eae', 'opa', 'valeu', 'tmj', 'blz']
const MAX_TEXTO = 1200

const normalizar = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

// Decide se o contato pode acontecer. Sem e-mail publicado, sem contato:
// nunca adivinhar endereço de recrutador. Sem teto configurado, também não
// envia: teto é decisão da pessoa, não valor que o código inventa.
/** @param {{ emailRecrutador: string | null, jaContatado?: boolean, enviadosHoje: number, tetoDiario?: number }} contato */
export function decidirContato({ emailRecrutador, jaContatado, enviadosHoje, tetoDiario }) {
  if (!emailRecrutador || !EMAIL_RE.test(emailRecrutador)) return { enviar: false, motivo: 'sem_contato_publicado' }
  if (jaContatado) return { enviar: false, motivo: 'ja_contatado' }
  if (typeof tetoDiario !== 'number' || !Number.isFinite(tetoDiario)) return { enviar: false, motivo: 'sem_teto_configurado' }
  if (enviadosHoje >= tetoDiario) return { enviar: false, motivo: 'teto_diario' }
  return { enviar: true, motivo: null }
}

// Prompt para a IA local escrever o texto. Só fato do currículo, nada inventado.
export function montarPrompt({ cargo, empresa, curriculoTexto }) {
  return [
    'Escreva um e-mail curto e formal para o recrutador da vaga abaixo.',
    `Cargo: ${cargo}`,
    `Empresa: ${empresa}`,
    'Regras: cite o cargo e a empresa, diga em uma frase por que a pessoa combina,',
    'use somente fatos presentes no currículo, sem gíria, sem emoji, no máximo',
    '1200 caracteres. Responda só com o texto do e-mail.',
    '',
    'Currículo:',
    curriculoTexto,
  ].join('\n')
}

// Conferência determinística antes de enviar. Qualquer falha barra o envio.
// Fato fora do currículo: número que não existe no corpus e termo vigiado
// inventado, com a mesma validação que o camaleão usa no currículo.
export function conferirTexto({ texto, cargo, empresa, corpus = '' }) {
  const problemas = []
  const corpo = String(texto ?? '').trim()
  if (!corpo) problemas.push('texto_vazio')
  if (corpo.length > MAX_TEXTO) problemas.push('texto_longo')
  if (EMOJI_RE.test(corpo)) problemas.push('emoji')
  const norm = normalizar(corpo)
  const palavras = new Set(norm.split(/[^a-z0-9]+/).filter(Boolean))
  if (GIRIAS.some((g) => palavras.has(g))) problemas.push('giria')
  if (cargo && !norm.includes(normalizar(cargo))) problemas.push('sem_cargo')
  if (empresa && !norm.includes(normalizar(empresa))) problemas.push('sem_empresa')
  const numsCorpus = new Set(numeros(`${corpus} ${cargo ?? ''} ${empresa ?? ''}`, { inteiro: true }).map((n) => n.replace(/,/g, '')))
  const numerosInventados = [...new Set(numeros(corpo, { inteiro: true }).filter((n) => !numsCorpus.has(n.replace(/,/g, ''))))]
  if (numerosInventados.length) problemas.push('numero_fora_do_curriculo')
  if (vigiadasInventadas(corpo, normalizar(corpus)).length) problemas.push('fato_fora_do_curriculo')
  return { ok: problemas.length === 0, problemas }
}

// Linhas de 76 caracteres, o limite do MIME para base64.
const emBase64 = (dados) =>
  Buffer.from(dados)
    .toString('base64')
    .replace(/.{76}(?=.)/g, '$&\r\n')

// Cabeçalho só aceita ASCII: acento vai como palavra codificada (RFC 2047), o que também barra quebra de linha no assunto.
const cabecalho = (texto) =>
  texto
    .match(/.{1,10}/gsu)
    .map((parte) => `=?UTF-8?B?${Buffer.from(parte).toString('base64')}?=`)
    .join('\r\n ')

// Monta a mensagem MIME com o PDF do currículo camaleão anexado.
export function montarMime({ para, assunto, texto, pdf, nomePdf = 'curriculo.pdf' }) {
  const boundary = 'fastapply-boundary'
  const nome = nomePdf.replace(/["\\\r\n]/g, '')
  const linhas = [
    `To: ${para}`,
    `Subject: ${cabecalho(assunto)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    emBase64(texto.replace(/\r?\n/g, '\r\n')),
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${nome}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${nome}"`,
    '',
    emBase64(pdf),
    '',
    `--${boundary}--`,
  ]
  return Buffer.from(linhas.join('\r\n')).toString('base64url')
}

// Uma chamada ao Gmail e o que dá para afirmar sobre ela, no vocabulário da API.
async function chamarGmail(raw, accessToken, fetchImpl) {
  let resposta
  try {
    resposta = await fetchImpl(URL_ENVIO, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
      redirect: 'error',
      signal: AbortSignal.timeout(TEMPO_LIMITE_ENVIO_MS),
    })
  } catch (erro) {
    return NADA_SAIU.includes(erro.cause?.code)
      ? { resultado: 'nao_enviado', motivo: 'gmail_indisponivel' }
      : { resultado: 'desconhecido', motivo: 'desconhecido' }
  }
  if (resposta.ok) {
    const dados = await resposta.json().catch(() => ({}))
    return { resultado: 'enviado', motivo: null, id: dados.id ?? null }
  }
  const recusa = await resposta.json().catch(() => ({}))
  if (resposta.status === 401 || (resposta.status === 403 && !NAO_E_ACESSO.includes(recusa?.error?.errors?.[0]?.reason)))
    return { resultado: 'falha_confirmada', motivo: 'gmail_reconectar', orientacao: COMO_RECONECTAR }
  // 408 e 5xx não dizem se a mensagem entrou.
  if (resposta.status >= 500 || resposta.status === 408) return { resultado: 'desconhecido', motivo: 'desconhecido' }
  return { resultado: 'falha_confirmada', motivo: `gmail_${resposta.status}` }
}

// Envia uma mensagem já validada, uma vez, se a API autorizar. Devolve sempre o
// resultado da tentativa, sem token, texto nem endereço. Guarde a chave antes de
// chamar: repetir a chave nunca envia de novo. Com registrado falso, a API não
// soube do resultado: chame registrarResultado de novo, nunca reenvie.
/** @param {Record<string, any>} mensagem */
export async function enviarContato({
  candidaturaId,
  chave,
  para,
  cargo,
  empresa,
  texto,
  pdf,
  nomePdf = 'curriculo.pdf',
  env = process.env,
  tokenEm = caminhoToken(env),
  credencialEm,
  fetchImpl = fetch,
}) {
  const recusa = (motivo, extra) => ({ enviado: false, motivo, ...extra })
  // Tudo que dá para conferir aqui vem antes da reserva, para não gastar a vaga do dia.
  if (!pdf?.length) return recusa('pdf_ausente')
  if (!EMAIL_RE.test(para ?? '')) return recusa('destinatario_invalido')
  if (!cargo || !empresa || !texto?.trim()) return recusa('mensagem_incompleta')
  if (!carregarCredencial(credencialEm)) return recusa('robo_desconectado')
  const raw = montarMime({ para, assunto: `Candidatura: ${cargo} na ${empresa}`, texto, pdf, nomePdf })

  let accessToken
  try {
    accessToken = await obterAccessToken({ clientId: env.GMAIL_CLIENT_ID, clientSecret: env.GMAIL_CLIENT_SECRET, caminho: tokenEm, fetchImpl })
  } catch (erro) {
    return [400, 401, 403].includes(erro.status) ? recusa('gmail_reconectar', { orientacao: COMO_RECONECTAR }) : recusa('gmail_indisponivel')
  }
  if (!accessToken) return recusa('gmail_desconectado', { orientacao: COMO_RECONECTAR })

  let contato
  try {
    contato = await reservarContato({ candidaturaId, chave, caminho: credencialEm, fetchImpl })
  } catch (erro) {
    if (erro instanceof ErroDaApi) return recusa(erro.codigo)
    if (['TypeError', 'TimeoutError'].includes(erro.name)) return recusa('api_indisponivel')
    throw erro
  }
  if (contato?.autorizado !== true) return recusa('nao_autorizado', { contatoId: contato?.id, resultado: contato?.situacao })

  const { resultado, ...envio } = await chamarGmail(raw, accessToken, fetchImpl)
  let registrado = true
  try {
    await registrarResultado({ contatoId: contato.id, resultado, caminho: credencialEm, fetchImpl })
  } catch {
    registrado = false
  }
  // Token recusado: vence o guardado, e a próxima tentativa descobre a revogação antes de reservar.
  if (envio.motivo === 'gmail_reconectar') {
    const guardado = carregarToken(tokenEm)
    try {
      if (guardado) salvarToken({ ...guardado, expiraEm: 0 }, tokenEm)
    } catch {
      // O resultado da tentativa importa mais do que este ajuste.
    }
  }
  return { enviado: resultado === 'enviado', ...envio, contatoId: contato.id, resultado, registrado }
}

// Fluxo completo da tarefa contact_recruiter. gerarTexto é a IA local; o resto
// dos campos (candidaturaId, chave e caminhos) segue para enviarContato.
export async function contatarRecrutador({ vaga, emailRecrutador, jaContatado = false, enviadosHoje = 0, tetoDiario, curriculoTexto, gerarTexto, ...envio }) {
  const decisao = decidirContato({ emailRecrutador, jaContatado, enviadosHoje, tetoDiario })
  if (!decisao.enviar) return { enviado: false, motivo: decisao.motivo }
  if (!envio.pdf?.length) return { enviado: false, motivo: 'pdf_ausente' }

  const texto = await gerarTexto(montarPrompt({ cargo: vaga.cargo, empresa: vaga.empresa, curriculoTexto }))
  const conferencia = conferirTexto({ texto, cargo: vaga.cargo, empresa: vaga.empresa, corpus: curriculoTexto })
  if (!conferencia.ok) return { enviado: false, motivo: 'texto_reprovado', problemas: conferencia.problemas }

  return enviarContato({ ...envio, para: emailRecrutador, cargo: vaga.cargo, empresa: vaga.empresa, texto })
}
