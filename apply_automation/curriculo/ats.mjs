// Nota de ATS de um currículo em LaTeX, com as mesmas regras e os mesmos casos de teste da API.
// A nota oficial é a da API (backend/internal/ats/ats.go). Esta é auxiliar, para o robô conferir antes de enviar.
// As regras ficam em backend/internal/ats/rubric.json. Mudou o cálculo aqui, mude lá:
// os casos de cases.json, na mesma pasta, acusam a diferença.
import { readFileSync } from 'node:fs'

const PASTA_DA_RUBRICA = new URL('../../backend/internal/ats/', import.meta.url)
export const lerDaRubrica = (/** @type {string} */ nome) => JSON.parse(readFileSync(new URL(nome, PASTA_DA_RUBRICA), 'utf8'))
export const RUBRICA = lerDaRubrica('rubric.json')

const juntarEspacos = (texto) => texto.replace(/\s+/g, ' ').replace(/^ | $/g, '')
const normalizar = (texto) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const semComentarios = (tex) => tex.replace(/(^|[^\\])%[^\n]*/gm, '$1')

function textoPuro(fonte) {
  const inicio = fonte.indexOf('\\begin{document}')
  return juntarEspacos(
    (inicio >= 0 ? fonte.slice(inicio) : fonte)
      .replace(/\\(begin|end)\{[^}]*\}(\[[^\]]*\])?/g, ' ')
      .replace(/\\([%&$#_])/g, '$1')
      .replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])?/g, ' ')
      .replace(/[{}~\\]/g, ' '),
  )
}

// peso × parte ÷ todo, com a metade para cima e só com inteiros.
const proporcao = (peso, parte, todo) => Math.floor((2 * peso * parte + todo) / (2 * todo))
const preencher = (modelo, valores) => modelo.replace(/\{(\w+)\}/g, (inteiro, nome) => (nome in valores ? String(valores[nome]) : inteiro))
const criterio = (id, pontos, dica) => ({ id, nome: RUBRICA[id].nome, pontos, maximo: RUBRICA[id].peso, dica })
const dicaDe = (id, pontos, valores) => preencher(pontos === RUBRICA[id].peso ? RUBRICA[id].certo : RUBRICA[id].falta, valores)

function lista(id, texto) {
  const { itens, peso } = RUBRICA[id]
  const faltam = itens.filter(({ padrao }) => !new RegExp(padrao).test(texto)).map(({ nome }) => nome)
  const pontos = proporcao(peso, itens.length - faltam.length, itens.length)
  return criterio(id, pontos, dicaDe(id, pontos, { faltam: faltam.join(', ') }))
}

function demanda(vagas) {
  const contagem = new Map()
  for (const palavra of vagas.flat().map(juntarEspacos)) {
    const chave = normalizar(palavra)
    if (chave === '') continue
    if (!contagem.has(chave)) contagem.set(chave, { palavra, vagas: 0 })
    contagem.get(chave).vagas++
  }
  return [...contagem.values()].sort((a, b) => b.vagas - a.vagas)
}

// Só a palavra inteira: Java não está em JavaScript, nem C em C++ e C#.
function contem(texto, palavra) {
  for (let em = texto.indexOf(palavra); em >= 0; em = texto.indexOf(palavra, em + 1)) {
    const fim = em + palavra.length
    if (!/[a-z0-9]/.test(texto[em - 1] ?? '') && !/[a-z0-9+#]/.test(texto[fim] ?? '')) return true
  }
  return false
}

function palavras(presentes, lacunas) {
  const { peso, mostrar, certo, falta, semVagas } = RUBRICA.palavras
  const soma = (lista) => lista.reduce((total, { vagas }) => total + vagas, 0)
  const cobertas = soma(presentes)
  const pedidas = cobertas + soma(lacunas)
  if (pedidas === 0) return criterio('palavras', peso, semVagas)
  const faltam = lacunas
    .slice(0, mostrar)
    .map(({ palavra }) => palavra)
    .join(', ')
  return criterio('palavras', proporcao(peso, cobertas, pedidas), lacunas.length === 0 ? certo : preencher(falta, { faltam }))
}

function resultados(fonte) {
  const { peso, metaPorCento, item, semItens } = RUBRICA.resultados
  const itens = fonte.split(new RegExp(item)).slice(1)
  if (itens.length === 0) return criterio('resultados', 0, semItens)
  const comNumero = itens.filter((trecho) => /[0-9]/.test(textoPuro(trecho.split('\\end{')[0]))).length
  const meta = itens.length * metaPorCento
  const pontos = proporcao(peso, Math.min(comNumero * 100, meta), meta)
  return criterio('resultados', pontos, dicaDe('resultados', pontos, { comNumero, total: itens.length }))
}

function leitura(fonte) {
  const { peso, desconto, problemas } = RUBRICA.leitura
  const achados = problemas.filter(({ padrao, quando }) => new RegExp(padrao).test(fonte) === (quando === 'tem')).map(({ dica }) => dica)
  const pontos = Math.max(0, peso - achados.length * desconto)
  return criterio('leitura', pontos, dicaDe('leitura', pontos, { problemas: achados.join('; ') }))
}

function tamanho(texto) {
  const { peso, minimo, maximo } = RUBRICA.tamanho
  const total = texto.split(' ').length
  const pontos = total >= minimo && total <= maximo ? peso : 0
  return criterio('tamanho', pontos, dicaDe('tamanho', pontos, { total, minimo, maximo }))
}

/**
 * A nota vem em décimos, de 0 a 100: 59 é 5,9.
 * @param {string} tex o currículo
 * @param {string[][]} vagas as palavras que cada vaga pede
 */
export function avaliar(tex, vagas) {
  const fonte = semComentarios(tex.replace(/\r\n?/g, '\n'))
  const texto = textoPuro(fonte)
  const normal = normalizar(texto)
  const pedidas = demanda(vagas)
  const presentes = pedidas.filter(({ palavra }) => contem(normal, normalizar(palavra)))
  const lacunas = pedidas.filter((pedida) => !presentes.includes(pedida))
  const { versao, faixas, semCurriculo } = RUBRICA
  if (texto === '') return { versao, nota: 0, faixa: semCurriculo.faixa, criterios: [], presentes, lacunas, falta: [semCurriculo.dica] }

  const titulos = [...fonte.matchAll(new RegExp(RUBRICA.secoes.titulo, 'g'))].map((achado) => achado[1]).join(' | ')
  const criterios = [
    palavras(presentes, lacunas),
    lista('secoes', normalizar(titulos)),
    resultados(fonte),
    // Alguns modelos guardam os links antes de o documento começar.
    lista('contato', normalizar(`${texto}\n${textoPuro(fonte.replaceAll('\\begin{document}', ' '))}`)),
    leitura(fonte),
    tamanho(texto),
  ]
  const nota = criterios.reduce((soma, { pontos }) => soma + pontos, 0)
  const falta = criterios.filter(({ pontos, maximo }) => pontos < maximo).map(({ dica }) => dica)
  return { versao, nota, faixa: faixas.find(({ minimo }) => nota >= minimo).id, criterios, presentes, lacunas, falta }
}
