import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { domMax, LazyMotion } from 'motion/react'
import Quadro from '@/componentes/Quadro'
import { iniciarDemonstracao } from '@/dados/exemplo'
import { type Candidatura, ETAPAS, type Etapa, NOME_ETAPA } from '@/dominio/tipos'
import { useLoja } from '@/estado/loja'
import Candidaturas from '@/telas/Candidaturas'

iniciarDemonstracao()
const inicial = useLoja.getState()
const LARGURA = 268
const DISTANCIA = 280
const ALTURA_CARTAO = 136

// jsdom não tem layout: põe as colunas lado a lado, cada uma com 800 px de altura.
function retangulo(this: Element): DOMRect {
  const coluna = this.closest('section')
  const indice = coluna ? ETAPAS.findIndex((e) => NOME_ETAPA[e] === coluna.getAttribute('aria-label')) : 0
  const ehCartao = this.getAttribute('aria-roledescription') !== null
  const x = indice * DISTANCIA
  const y = ehCartao ? 60 : 0
  const altura = ehCartao ? 128 : 800
  return { x, y, left: x, top: y, width: LARGURA, height: altura, right: x + LARGURA, bottom: y + altura, toJSON() {} } as DOMRect
}

const centroDa = (etapa: Etapa) => ({ clientX: ETAPAS.indexOf(etapa) * DISTANCIA + LARGURA / 2, clientY: 400 })
// O vão de 12 px entre Enviada e Triagem: o ponteiro não está em coluna nenhuma, mas o cartão ainda encosta nas duas.
const VAO = { clientX: LARGURA + (DISTANCIA - LARGURA) / 2, clientY: 400 }

const esperar = () => act(() => new Promise((r) => setTimeout(r, 0)))

function cartao(id: string, etapa: Etapa): Candidatura {
  return { ...inicial.candidaturas[0], id, etapa, empresa: `Empresa ${id}`, arquivada: false }
}

function QuadroDaLoja() {
  return <Quadro candidaturas={useLoja((s) => s.candidaturas)} />
}

function montar(candidaturas: Candidatura[]) {
  useLoja.setState({ candidaturas, aviso: null })
  render(
    <LazyMotion features={domMax}>
      <QuadroDaLoja />
    </LazyMotion>,
  )
}

const coluna = (etapa: Etapa) => screen.getByRole('region', { name: NOME_ETAPA[etapa] })
const contagem = (etapa: Etapa) => within(coluna(etapa)).getByRole('heading').textContent?.replace(NOME_ETAPA[etapa], '')
const rolagemDa = (etapa: Etapa) => within(coluna(etapa)).getByRole('list').parentElement as HTMLElement
const etapaDe = (id: string) => useLoja.getState().candidaturas.find((c) => c.id === id)?.etapa
const cartaoDe = (empresa: string) => screen.getByRole('button', { name: new RegExp(empresa) })

async function pegarComMouse(elemento: HTMLElement) {
  // Pega pela borda esquerda: no vão, o cartão fica quase todo sobre Triagem, e a coluna errada seria escolhida.
  const clientX = 10
  const clientY = 400
  fireEvent.mouseDown(elemento, { clientX, clientY })
  fireEvent.mouseMove(document, { clientX: clientX + 10, clientY })
  await esperar()
}

async function moverMouse(para: { clientX: number; clientY: number }) {
  fireEvent.mouseMove(document, para)
  await esperar()
}

async function soltarMouse(em: { clientX: number; clientY: number }) {
  await moverMouse(em)
  fireEvent.mouseUp(document, em)
  // Por 50 ms depois de soltar, o dnd-kit engole cliques; sem esperar, o primeiro clique do teste seguinte se perde.
  await act(() => new Promise((r) => setTimeout(r, 60)))
}

async function arrastarComTeclado(elemento: HTMLElement, fim: '[Space]' | '[Escape]') {
  const usuario = userEvent.setup()
  elemento.focus()
  await usuario.keyboard('[Space]')
  await usuario.keyboard('[ArrowRight]')
  await usuario.keyboard(fim)
}

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  // matches: true também liga o movimento reduzido, então a queda não anima e o teste não espera animação.
  window.matchMedia = ((media: string) => ({ matches: true, media, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(retangulo)
})
afterEach(() => useLoja.setState(inicial, true))
afterAll(() => vi.restoreAllMocks())

describe('quadro', () => {
  it('move com o mouse: muda a etapa, as contagens e mostra o Desfazer', async () => {
    montar([cartao('a', 'enviada')])
    await pegarComMouse(cartaoDe('Empresa a'))
    await soltarMouse(centroDa('triagem'))
    expect(etapaDe('a')).toBe('triagem')
    expect(contagem('enviada')).toBe('0')
    expect(contagem('triagem')).toBe('1')
    expect(useLoja.getState().aviso?.desfazer).toBeDefined()
  })

  it('soltar no vão entre colunas não muda nada', async () => {
    montar([cartao('a', 'enviada')])
    await pegarComMouse(cartaoDe('Empresa a'))
    await soltarMouse(VAO)
    expect(etapaDe('a')).toBe('enviada')
    expect(useLoja.getState().aviso).toBeNull()
  })

  it('Esc cancela sem mudar a loja', async () => {
    montar([cartao('a', 'enviada')])
    const origem = cartaoDe('Empresa a')
    await arrastarComTeclado(origem, '[Escape]')
    expect(etapaDe('a')).toBe('enviada')
    expect(useLoja.getState().aviso).toBeNull()
    expect(document.body).toHaveTextContent(/Empresa a voltou para o lugar/)
    expect(origem).toHaveFocus()
  })

  it('muda de etapa pelo teclado e anuncia a nova em português', async () => {
    montar([cartao('a', 'enviada')])
    await arrastarComTeclado(cartaoDe('Empresa a'), '[Space]')
    expect(etapaDe('a')).toBe('triagem')
    expect(document.body).toHaveTextContent(/Empresa a solta em Triagem/)
    expect(within(coluna('triagem')).getByRole('button', { name: /Empresa a/ })).toHaveFocus()
    expect(contagem('enviada')).toBe('0')
    expect(contagem('triagem')).toBe('1')
    expect(useLoja.getState().aviso?.desfazer).toBeDefined()
  })

  it('anuncia cada etapa, sem mover com setas verticais nem ultrapassar as bordas', async () => {
    montar([cartao('a', 'enviada')])
    const usuario = userEvent.setup()
    const status = screen.getByRole('status', { name: 'Movimento pelo teclado' })
    cartaoDe('Empresa a').focus()
    await usuario.keyboard('[Space][ArrowLeft]')
    expect(status).toHaveTextContent('Empresa a pega.')
    for (const etapa of ETAPAS.slice(1)) {
      await usuario.keyboard('[ArrowRight][ArrowUp][ArrowDown]')
      expect(status).toHaveTextContent(`Empresa a sobre ${NOME_ETAPA[etapa]}.`)
      expect(etapaDe('a')).toBe('enviada')
    }
    await usuario.keyboard('[ArrowRight]')
    expect(status).toHaveTextContent('Empresa a sobre Recusada.')
    await usuario.keyboard('[Enter]')
    expect(etapaDe('a')).toBe('recusada')
  })

  it('numa coluna rolada com centenas de cartões, a rolagem não pula', async () => {
    const muitas = Array.from({ length: 650 }, (_, i) => cartao(`t${i}`, 'triagem'))
    montar([cartao('a', 'enviada'), ...muitas])
    const rolagem = rolagemDa('triagem')
    rolagem.scrollTop = 1000

    await pegarComMouse(cartaoDe('Empresa a'))
    await moverMouse(centroDa('triagem'))
    expect(rolagem.scrollTop).toBe(1000 + ALTURA_CARTAO)

    await moverMouse(VAO)
    expect(rolagem.scrollTop).toBe(1000)

    await soltarMouse(centroDa('triagem'))
    expect(etapaDe('a')).toBe('triagem')
    expect(contagem('triagem')).toBe('651')
    expect(rolagem.scrollTop).toBe(1000 + ALTURA_CARTAO)
  })

  it('mostra 20 por vez e o "Ver mais" traz o próximo lote', async () => {
    montar(Array.from({ length: 45 }, (_, i) => cartao(`t${i}`, 'enviada')))
    const cartoes = () => within(coluna('enviada')).getAllByRole('listitem')
    expect(cartoes()).toHaveLength(20)
    expect(contagem('enviada')).toBe('45')

    await userEvent.click(screen.getByRole('button', { name: 'Ver mais (25 restantes)' }))
    expect(cartoes()).toHaveLength(40)
    expect(within(cartoes()[20]).getByRole('button')).toHaveFocus()

    await userEvent.click(screen.getByRole('button', { name: 'Ver mais (5 restantes)' }))
    expect(cartoes()).toHaveLength(45)
    expect(screen.queryByRole('button', { name: /Ver mais/ })).toBeNull()
  })

  it('o cartão movido entra no topo de uma coluna com limite', async () => {
    montar([cartao('movida', 'enviada'), ...Array.from({ length: 25 }, (_, i) => cartao(`t${i}`, 'triagem'))])
    await pegarComMouse(cartaoDe('Empresa movida'))
    await soltarMouse(centroDa('triagem'))
    const cartoes = within(coluna('triagem')).getAllByRole('listitem')
    expect(cartoes).toHaveLength(20)
    expect(cartoes[0]).toHaveTextContent('Empresa movida')
    expect(contagem('triagem')).toBe('26')
    expect(screen.getByRole('button', { name: 'Ver mais (6 restantes)' })).toBeInTheDocument()
  })

  it('mudar a busca volta para o primeiro lote, conta só o filtrado e mantém a rolagem lateral', async () => {
    const alfa = Array.from({ length: 650 }, (_, i) => ({ ...cartao(`a${i}`, 'enviada'), empresa: 'Alfa' }))
    const beta = Array.from({ length: 10 }, (_, i) => ({ ...cartao(`b${i}`, 'enviada'), empresa: 'Beta' }))
    useLoja.setState({ candidaturas: [...alfa, ...beta] })
    render(
      <LazyMotion features={domMax}>
        <Candidaturas />
      </LazyMotion>,
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Ver mais (640 restantes)' }))
    const quadro = coluna('enviada').parentElement as HTMLElement
    quadro.scrollLeft = 700
    await userEvent.type(screen.getByLabelText('Buscar empresa ou cargo'), 'Alfa')
    expect(await screen.findByRole('button', { name: 'Ver mais (630 restantes)' })).toBeInTheDocument()
    expect(contagem('enviada')).toBe('650')
    // No celular, quem está na coluna Técnica continua nela ao digitar.
    expect(coluna('enviada').parentElement).toBe(quadro)
    expect(quadro.scrollLeft).toBe(700)
  })
})
