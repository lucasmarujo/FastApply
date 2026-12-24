// Helpers comuns às fontes de vagas (vagas.mjs, candidatar.mjs e fontes/*.mjs).
// Regra do produto: nunca candidatar a uma empresa que a pessoa bloqueou (bloqueadas.json), em nenhuma fonte.
// Nada fica fixo no código: a lista e os cargos vêm da pasta de dados de cada pessoa (VAGAS_DIR).
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

// O navegador pode usar outro cwd. Resolva o arquivo no sistema de arquivos antes de enviar o comando.
export function comandoUpload(seletor, arquivo) {
  return ['upload', seletor, realpathSync.native(arquivo)]
}

// "Acme Tecnologia Ltda." → "acmetecnologialtda": minúsculas, sem acento, sem espaço, hífen ou pontuação.
export function normalizarEmpresa(nome) {
  return String(nome ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '')
}

// true quando o nome (ou slug) da empresa contém um slug de bloqueadas.json, normalizados.
// Slug curto (menos de 4 letras) só bloqueia se for igual, para não pegar empresas por acaso.
export function empresaBloqueada(nome, bloqueadas = []) {
  const alvo = normalizarEmpresa(nome)
  if (!alvo) return false
  return (Array.isArray(bloqueadas) ? bloqueadas : [])
    .map(normalizarEmpresa)
    .filter(Boolean)
    .some((bloqueada) => (bloqueada.length >= 4 ? alvo.includes(bloqueada) : alvo === bloqueada))
}

// O slug bloqueado citado num texto livre (título e texto da página logo antes do clique final), ou null.
// Aceita espaço, ponto, hífen ou sublinhado entre as letras ("Acme Corp" para "acmecorp") e exige borda de
// palavra nas pontas: "acme" não pega "acmesoft". Slug curto (menos de 4 letras) só vale escrito junto.
export function bloqueadaNoTexto(texto, bloqueadas = []) {
  const alvo = String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
  return (
    (Array.isArray(bloqueadas) ? bloqueadas : []).find((bloqueada) => {
      const letras = [...normalizarEmpresa(bloqueada)]
      if (!letras.length) return false
      const corpo = letras.join(letras.length >= 4 ? '[\\s._-]*' : '')
      return new RegExp(`(^|[^a-z0-9])${corpo}($|[^a-z0-9])`).test(alvo)
    }) ?? null
  )
}

// A lista de slugs bloqueados em <dir>/bloqueadas.json. Sem arquivo: nenhuma empresa bloqueada.
// Arquivo quebrado para tudo com erro: seguir sem a lista poderia mandar candidatura para quem a pessoa bloqueou.
export function lerBloqueadas(dir = process.env.VAGAS_DIR || '/dados/vagas') {
  const caminho = join(dir, 'bloqueadas.json')
  if (!existsSync(caminho)) return []
  let lista
  try {
    lista = JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    throw new Error(`${caminho} não é um JSON válido: corrija (lista de empresas, ex.: ["acme"]) antes de buscar ou enviar`)
  }
  if (!Array.isArray(lista)) throw new Error(`${caminho} precisa ser uma lista de empresas, ex.: ["acme", "outra-empresa"]`)
  return lista.map(String)
}

function listaDeTextos(valor) {
  return Array.isArray(valor) ? valor.map((v) => String(v).trim()).filter(Boolean) : []
}

// Os cargos que a pessoa procura, em <dir>/cargos.json: { "cargos": ["software engineer", ...], "fora": ["staff", ...] }.
// Sem arquivo: null, e cada fonte usa o padrão documentado (desenvolvimento de software). Arquivo quebrado ou sem
// cargos para com erro: nunca busca em silêncio com regras que a pessoa não escolheu.
export function lerCargos(dir = process.env.VAGAS_DIR || '/dados/vagas') {
  const caminho = join(dir, 'cargos.json')
  if (!existsSync(caminho)) return null
  let dados
  try {
    dados = JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    throw new Error(`${caminho} não é um JSON válido: corrija ou apague o arquivo para usar os cargos padrão`)
  }
  const cargos = listaDeTextos(dados?.cargos)
  if (!cargos.length) throw new Error(`${caminho} precisa de "cargos" com pelo menos um cargo, ex.: { "cargos": ["software engineer"] }`)
  return { cargos, fora: listaDeTextos(dados?.fora) }
}

// As cidades em que a pessoa aceita vaga presencial ou híbrida, em <dir>/cidades.json: ["Joinville", "Blumenau"].
// Sem arquivo: null, e o robô segue só com vaga remota. Arquivo quebrado ou lista vazia para com erro: seguir só
// com remoto em silêncio esconderia da pessoa que o arquivo dela não está valendo.
export function lerCidades(dir = process.env.VAGAS_DIR || '/dados/vagas') {
  const caminho = join(dir, 'cidades.json')
  if (!existsSync(caminho)) return null
  let lista
  try {
    lista = JSON.parse(readFileSync(caminho, 'utf8'))
  } catch {
    throw new Error(`${caminho} não é um JSON válido: corrija ou apague o arquivo para buscar só vaga remota`)
  }
  const cidades = listaDeTextos(lista)
  if (!cidades.length) throw new Error(`${caminho} precisa de uma lista com pelo menos uma cidade, ex.: ["Joinville"], ou apague o arquivo`)
  return cidades
}

function comparavel(texto) {
  const limpo = String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return ` ${limpo} `
}

// O título serve aos cargos configurados: contém um dos cargos e nenhum termo de "fora", como palavras inteiras,
// sem diferença de maiúscula, acento ou pontuação ("Node.js Developer" serve a "node js developer").
export function cargoConfigurado(titulo, { cargos = [], fora = [] } = {}) {
  const alvo = comparavel(titulo)
  const tem = (termo) => comparavel(termo).trim() !== '' && alvo.includes(comparavel(termo))
  return cargos.some(tem) && !fora.some(tem)
}

// Trechos de um local: "Hybrid - Joinville, SC" → [" hybrid ", " joinville ", " sc "]. " - " com espaço separa; "Embu-Guaçu" não.
const trechos = (texto) =>
  String(texto ?? '')
    .split(/[,/()]|\s-\s/)
    .map(comparavel)
    .filter((trecho) => trecho.trim())

// Algum local da vaga (separados por "|") tem um trecho igual à cidade, sem diferença de maiúscula ou acento: "Joinville,
// SC, Brasil" serve a "joinville", e "São José dos Pinhais" não serve a "São José". A cidade escrita com o estado
// ("São José, SC") exige o estado no mesmo local.
export function naCidade(local, cidades) {
  const locais = String(local ?? '')
    .split('|')
    .map(trechos)
  return (cidades ?? []).some((cidade) => {
    const [nome, ...resto] = trechos(cidade)
    return nome && locais.some((partes) => partes.includes(nome) && resto.every((parte) => partes.includes(parte)))
  })
}

// Nome de arquivo seguro para o id da vaga (o mesmo do camaleao.mjs: "ashby:acme:x1" → "ashby-acme-x1").
export function nomeSeguro(id) {
  return String(id)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120)
}

// Descrição gravada da vaga (vagas.mjs buscar guarda a de cada vaga nova): o camaleão usa quando não há API do ATS.
export function caminhoDescricao(id, dir = process.env.VAGAS_DIR || '/dados/vagas') {
  return join(dir, 'descricoes', `${nomeSeguro(id)}.txt`)
}

export function lerDescricao(id, dir) {
  const caminho = caminhoDescricao(id, dir)
  return existsSync(caminho) ? readFileSync(caminho, 'utf8') : null
}
