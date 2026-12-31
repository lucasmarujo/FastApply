import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { domMax, LazyMotion } from 'motion/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Avisos } from '@/componentes/Avisos'
import { DetalheCandidatura } from '@/componentes/DetalheCandidatura'
import { FormularioNova } from '@/componentes/FormularioNova'
import { BuscaCheia } from '@/componentes/mobile/BuscaCheia'
import { useDialogoAberto } from '@/componentes/ui/dialogoAberto'
import type { Candidatura } from '@/dominio/tipos'
import { abrirBusca, fecharBusca } from '@/estado/busca'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'
import Candidaturas from '@/telas/Candidaturas'
import CandidaturasMobile from '@/telas/mobile/Candidaturas'

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 128,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 128,
      })),
  }),
}))

const lojaInicial = useLoja.getState()
const telaInicial = useTela.getState()
const real: Candidatura = {
  id: 'app-a',
  empresa: 'Empresa Real',
  cargo: 'Engenharia',
  plataforma: 'Gupy',
  etapa: 'enviada',
  aderencia: null,
  salario: null,
  palavras: [],
  historico: [{ etapa: 'enviada', em: 10 }],
  enviadaEm: 10,
  atualizadaEm: 10,
  peloRobo: false,
  arquivada: false,
  notas: '',
}
const movida: Candidatura = {
  ...real,
  etapa: 'triagem',
  atualizadaEm: 20,
  historico: [...real.historico, { etapa: 'triagem', em: 20 }],
}
const json = (status: number, corpo: unknown = {}, headers?: HeadersInit) => new Response(JSON.stringify(corpo), { status, headers })
const bloqueio = (retryAfter?: string) => json(429, {}, retryAfter === undefined ? undefined : { 'Retry-After': retryAfter })
const pagina = (total = 1, totalPaginas = 1) =>
  json(200, {
    dados: [real],
    pagina: 1,
    limite: 20,
    quantidade: 1,
    total,
    totalPaginas,
  })
const aviso = (segundos: number) => `Muitos pedidos seguidos. Tente de novo em ${segundos} s.`
// O jsdom não abre popover, então o aviso conta como escondido.
const OCULTO = { hidden: true }
const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const montar = (ui: React.ReactNode) => render(<LazyMotion features={domMax}>{ui}</LazyMotion>)
const buscar = () => vi.mocked(fetch)
const TELAS = [
  ['computador', Candidaturas],
  ['celular', CandidaturasMobile],
] as const

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView = () => {}
  HTMLElement.prototype.showPopover = () => {}
})

beforeEach(() => {
  useLoja.setState(lojaInicial, true)
  useTela.setState(telaInicial, true)
  useLoja.getState().definirConta('a')
  vi.stubGlobal('fetch', vi.fn<typeof fetch>())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('um aviso que chega quando o diálogo acabou de sair da página não derruba a tela', () => {
  const abrir = vi.spyOn(HTMLElement.prototype, 'showPopover').mockImplementation(function (this: HTMLElement) {
    if (!this.isConnected) throw new DOMException('Invalid on disconnected popover elements', 'InvalidStateError')
  })
  montar(<Avisos />)
  act(() => {
    useDialogoAberto.setState({ dialogo: document.createElement('dialog') })
    useLoja.getState().avisar({ texto: 'Robô desconectado' })
  })
  expect(abrir).not.toHaveBeenCalled()
  act(() => useDialogoAberto.setState({ dialogo: null }))
  expect(screen.getByText('Robô desconectado')).toBeInTheDocument()
  expect(abrir).toHaveBeenCalled()
  abrir.mockRestore()
})

describe('429 numa escrita', () => {
  it('ao mover, a etapa fica como estava, o aviso é alerta com os segundos e nada se repete', async () => {
    vi.useFakeTimers()
    useLoja.setState({ candidaturas: [real] })
    buscar().mockResolvedValueOnce(bloqueio('7'))
    montar(<Avisos />)
    await act(async () => void (await useLoja.getState().mover(real.id, 'triagem')))
    expect(screen.getByRole('alert', OCULTO)).toHaveTextContent(aviso(7))
    expect(useLoja.getState().candidaturas[0].etapa).toBe('enviada')
    await passar(60_000)
    expect(buscar()).toHaveBeenCalledTimes(1)
  })

  it('ao desfazer, não diz que desfez, mantém a etapa salva e deixa tentar de novo', async () => {
    useLoja.setState({ candidaturas: [real] })
    buscar().mockResolvedValueOnce(json(200, movida)).mockResolvedValueOnce(bloqueio()).mockResolvedValueOnce(json(200, real))
    montar(<Avisos />)
    await act(async () => void (await useLoja.getState().mover(real.id, 'triagem')))
    await userEvent.click(screen.getByRole('button', { name: 'Desfazer', ...OCULTO }))
    expect(await screen.findByRole('alert', OCULTO)).toHaveTextContent(aviso(30))
    expect(screen.queryByText('Ação desfeita')).not.toBeInTheDocument()
    expect(useLoja.getState().candidaturas[0].etapa).toBe('triagem')
    expect(buscar()).toHaveBeenCalledTimes(2)
    await userEvent.click(within(screen.getByRole('alert', OCULTO)).getByRole('button', { name: 'Desfazer', ...OCULTO }))
    expect(await screen.findByText('Ação desfeita')).toBeInTheDocument()
    expect(useLoja.getState().candidaturas[0].etapa).toBe('enviada')
  })

  it.each([
    ['computador', 1440],
    ['celular', 390],
  ])('ao criar no %s, um clique duplo manda um pedido, mantém o texto e repete a chave', async (_nome, largura) => {
    vi.stubGlobal('innerWidth', largura)
    let responder!: (resposta: Response) => void
    buscar()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => (responder = resolve)))
      .mockResolvedValueOnce(json(201, real))
    useTela.getState().abrir({ tipo: 'nova' })
    montar(<FormularioNova />)
    await userEvent.type(screen.getByLabelText('Empresa'), 'Garoa')
    await userEvent.type(screen.getByLabelText('Cargo'), 'Dev')
    await userEvent.dblClick(screen.getByRole('button', { name: 'Adicionar' }))
    expect(screen.getByRole('button', { name: 'Adicionando…' })).toBeDisabled()
    expect(buscar()).toHaveBeenCalledTimes(1)
    await act(async () => responder(bloqueio('12')))
    expect(screen.getByRole('alert')).toHaveTextContent(aviso(12))
    expect(screen.getByLabelText('Empresa')).toHaveValue('Garoa')
    expect(useTela.getState().aberto).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    await waitFor(() => expect(useTela.getState().aberto).toBe(false))
    const chaves = buscar().mock.calls.map(([, opcoes]) => new Headers(opcoes?.headers).get('Idempotency-Key'))
    expect(chaves).toEqual([chaves[0], chaves[0]])
  })

  it('no detalhe, os botões de etapa ficam desabilitados durante o pedido', async () => {
    let responder!: (resposta: Response) => void
    useLoja.setState({ candidaturas: [real] })
    buscar().mockImplementationOnce(() => new Promise<Response>((resolve) => (responder = resolve)))
    montar(<DetalheCandidatura id={real.id} />)
    await userEvent.dblClick(screen.getByRole('radio', { name: 'Triagem' }))
    for (const opcao of screen.getAllByRole('radio')) expect(opcao).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('radio', { name: 'Triagem' })).toHaveFocus()
    expect(buscar()).toHaveBeenCalledTimes(1)
    await act(async () => responder(bloqueio()))
    expect(screen.getByRole('radio', { name: 'Triagem' })).toHaveAttribute('aria-disabled', 'false')
    expect(screen.getByRole('radio', { name: 'Enviada' })).toBeChecked()
  })
})

describe.each(TELAS)('429 ao listar no %s', (_nome, Tela) => {
  it.each([
    ['7', 7],
    [undefined, 30],
    ['amanhã', 30],
  ])('com Retry-After %s tenta uma vez depois de %i s e mostra a lista', async (cabecalho, segundos) => {
    vi.useFakeTimers()
    buscar()
      .mockResolvedValueOnce(bloqueio(cabecalho))
      .mockImplementationOnce(async () => pagina())
    montar(
      <>
        <Tela />
        <Avisos />
      </>,
    )
    await passar(0)
    expect(screen.getByRole('alert', OCULTO)).toHaveTextContent(aviso(segundos))
    await passar(segundos * 1000 - 1)
    expect(buscar()).toHaveBeenCalledTimes(1)
    await passar(1)
    expect(buscar()).toHaveBeenCalledTimes(2)
    expect(useLoja.getState().listaCandidaturas.estado).toBe('pronta')
  })

  it('na segunda falha mostra o erro com Tentar de novo e para', async () => {
    vi.useFakeTimers()
    buscar().mockImplementation(async () => bloqueio('5'))
    montar(<Tela />)
    await passar(60_000)
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
    expect(buscar()).toHaveBeenCalledTimes(2)
  })

  it('com espera acima do teto não tenta sozinho', async () => {
    vi.useFakeTimers()
    buscar().mockImplementation(async () => bloqueio('3600'))
    montar(<Tela />)
    await passar(3_600_000)
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
    expect(buscar()).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['fecha a tela', (fechar: () => void) => fechar()],
    ['sai da conta', () => useLoja.getState().limpar()],
    ['troca de conta', () => useLoja.getState().definirConta('b')],
  ])('cancela a espera quando a pessoa %s', async (_caso, acao) => {
    vi.useFakeTimers()
    buscar().mockImplementation(async () => bloqueio('5'))
    const tela = montar(<Tela />)
    await passar(0)
    act(() => acao(tela.unmount))
    await passar(60_000)
    expect(buscar()).toHaveBeenCalledTimes(1)
  })

  it('cancela a espera quando o filtro muda', async () => {
    vi.useFakeTimers()
    buscar()
      .mockResolvedValueOnce(bloqueio('5'))
      .mockImplementation(async () => pagina())
    montar(<Tela />)
    await passar(0)
    if (Tela === Candidaturas)
      fireEvent.change(screen.getByLabelText('Plataforma'), {
        target: { value: 'Gupy' },
      })
    else fireEvent.click(screen.getByRole('button', { name: /Triagem/ }))
    await passar(60_000)
    expect(buscar()).toHaveBeenCalledTimes(2)
  })
})

describe('digitação', () => {
  it('no computador, "garoa" na página 2 gera um pedido só, e limpar vale na hora', async () => {
    vi.useFakeTimers()
    buscar().mockImplementation(async () => pagina(22, 2))
    montar(<Candidaturas />)
    await passar(0)
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }))
    await passar(0)
    buscar().mockClear()
    const campo = screen.getByRole('searchbox', {
      name: 'Buscar empresa ou cargo',
    })
    for (let i = 1; i <= 5; i++) {
      fireEvent.change(campo, { target: { value: 'garoa'.slice(0, i) } })
      await passar(100)
    }
    await passar(300)
    expect(buscar()).toHaveBeenCalledTimes(1)
    expect(String(buscar().mock.calls[0][0])).toContain('busca=garoa&pagina=1&limite=20')
    fireEvent.change(campo, { target: { value: '' } })
    await passar(0)
    expect(buscar()).toHaveBeenCalledTimes(2)
    expect(String(buscar().mock.calls[1][0])).not.toContain('busca=')
    await passar(1000)
    expect(buscar()).toHaveBeenCalledTimes(2)
  })

  it('no celular, "garoa" gera um pedido só e o 429 tenta de novo uma vez', async () => {
    vi.useFakeTimers()
    buscar()
      .mockResolvedValueOnce(bloqueio('2'))
      .mockImplementation(async () => pagina())
    montar(<BuscaCheia />)
    act(() => abrirBusca())
    const campo = screen.getByPlaceholderText('Empresa, cargo ou tela')
    for (let i = 1; i <= 5; i++) {
      fireEvent.change(campo, { target: { value: 'garoa'.slice(0, i) } })
      await passar(100)
    }
    await passar(300)
    expect(buscar()).toHaveBeenCalledTimes(1)
    await passar(2000)
    expect(buscar()).toHaveBeenCalledTimes(2)
    expect(useLoja.getState().encontradas).toHaveLength(1)
    act(() => fecharBusca())
  })
})
