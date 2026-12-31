import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { domMax, LazyMotion } from 'motion/react'
import { INTERVALO_DA_LISTA } from '@/componentes/integracoes/RobosDaConta'
import { iniciarDemonstracao } from '@/dados/exemplo'
import { useIntegracoes } from '@/estado/integracoes'
import { useLoja } from '@/estado/loja'
import Integracoes from '@/telas/Integracoes'
import IntegracoesMobile from '@/telas/mobile/Integracoes'

const AGORA = new Date('2026-12-31T12:00:00Z').getTime()
const lojaInicial = useLoja.getState()
const inicial = useIntegracoes.getState()
const robo = (id: string, nome: string, online = true) => ({
  id,
  nome,
  versao: online ? '1.2.0' : '',
  online,
  gmail_conectado: false,
  pareado_em: '2026-12-31T11:00:00Z',
  visto_em: null,
})
const casa = robo('1', 'Notebook de casa')
const json = (status: number, corpo?: unknown) => new Response(corpo === undefined ? null : JSON.stringify(corpo), { status })
const codigo = () => json(201, { codigo: 'K7QMR2XD', expira_em: new Date(Date.now() + 600_000).toISOString() })
const buscar = vi.fn<typeof fetch>()
/** A API de mentira: cada rota responde o que o teste pôs aqui. */
let api: Record<'GET' | 'POST' | 'DELETE', () => Response | Promise<Response>>
const pedidos = (metodo: string) => buscar.mock.calls.filter(([, opcoes]) => opcoes?.method === metodo).length
const passar = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const clicar = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await passar()
}
let desktop = true

async function montar(Tela = Integracoes) {
  const tela = render(
    <LazyMotion features={domMax}>
      <Tela />
    </LazyMotion>,
  )
  await passar()
  return tela
}

const visibilidade = (estado: DocumentVisibilityState) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(estado)
  fireEvent(document, new Event('visibilitychange'))
}

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.matchMedia = ((media: string) => ({ matches: desktop, media, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(AGORA)
  localStorage.clear()
  useLoja.setState(lojaInicial, true)
  useIntegracoes.getState().reiniciar()
  useIntegracoes.setState(inicial, true)
  useLoja.getState().definirConta('a')
  api = { GET: () => json(200, []), POST: codigo, DELETE: () => json(204) }
  buscar.mockReset()
  buscar.mockImplementation(async (_, opcoes) => api[opcoes?.method as keyof typeof api]())
  vi.stubGlobal('fetch', buscar)
})
afterEach(() => {
  desktop = true
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe.each([
  ['computador', true, Integracoes],
  ['celular', false, IntegracoesMobile],
])('robôs da conta no %s', (_, largo, Tela) => {
  beforeEach(() => {
    desktop = largo
  })

  it('gera o código, mostra o tempo e o comando, e some quando o robô aparece online', async () => {
    const copiar = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText: copiar } })
    const registros = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')]
    await montar(Tela)
    expect(screen.getByText('Nenhum robô conectado ainda.')).toBeInTheDocument()
    await clicar('Gerar código')
    expect(screen.getByText('K7QMR2XD')).toBeInTheDocument()
    expect(screen.getByText(/Vale por 10:00/)).toBeInTheDocument()
    await passar(1000)
    expect(screen.getByText(/Vale por 9:59/)).toBeInTheDocument()
    await clicar('Copiar')
    expect(copiar).toHaveBeenCalledWith('node --env-file-if-exists=.env conta/robo.mjs conectar K7QMR2XD "Notebook de casa"')
    expect(JSON.stringify({ ...localStorage })).not.toContain('K7QMR2XD')
    for (const registro of registros) expect(JSON.stringify(registro.mock.calls)).not.toContain('K7QMR2XD')

    api.GET = () => json(200, [casa])
    await passar(INTERVALO_DA_LISTA)
    expect(screen.queryByText('K7QMR2XD')).not.toBeInTheDocument()
    const linha = within(screen.getByRole('listitem', { name: 'Notebook de casa' }))
    expect(linha.getByText('Online · versão 1.2.0')).toBeInTheDocument()
  })

  it('avisa que o código venceu e gera outro', async () => {
    await montar(Tela)
    await clicar('Gerar código')
    await passar(600_000)
    expect(screen.getByText('O código venceu.')).toHaveAttribute('aria-live', 'polite')
    expect(screen.queryByText('K7QMR2XD')).not.toBeInTheDocument()
    await clicar('Gerar outro código')
    expect(screen.getByText(/Vale por 10:00/)).toBeInTheDocument()
  })

  it('só desconecta depois de confirmar, e na falha o robô continua', async () => {
    api.GET = () => json(200, [casa])
    await montar(Tela)
    const confirmar = async () => {
      await clicar('Desconectar Notebook de casa')
      expect(pedidos('DELETE')).toBe(0 + falhas)
      const area = largo ? screen : within(screen.getByRole('dialog', { name: 'Desconectar Notebook de casa?' }))
      fireEvent.click(area.getByRole('button', { name: 'Desconectar' }))
      await passar(1000)
    }
    let falhas = 0
    api.DELETE = () => json(500, { detail: 'Erro no servidor.' })
    await confirmar()
    falhas = 1
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível desconectar. Erro no servidor.')
    expect(screen.getByRole('listitem', { name: 'Notebook de casa' })).toBeInTheDocument()
    if (largo) expect(screen.getByRole('button', { name: 'Desconectar Notebook de casa' })).toHaveFocus()

    api.DELETE = () => json(204)
    api.GET = () => json(200, [])
    await confirmar()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    expect(screen.getByText('Nenhum robô conectado ainda.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Seus robôs' })).toHaveFocus()
    expect(buscar).toHaveBeenCalledWith('/v1/robot-devices/1', expect.objectContaining({ method: 'DELETE' }))
  })
})

it('mostra carregando, o erro com nova tentativa e o robô offline', async () => {
  let responder: (resposta: Response) => void = () => {}
  api.GET = () =>
    new Promise<Response>((resolve) => {
      responder = resolve
    })
  await montar()
  expect(screen.getByRole('status')).toHaveTextContent('Carregando robôs…')
  expect(screen.getByRole('button', { name: 'Gerar código' })).toBeDisabled()
  responder(json(500))
  await passar()
  expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível carregar os robôs.')
  api.GET = () => json(200, [robo('2', 'PC', false)])
  await clicar('Tentar de novo')
  expect(screen.getByText('Offline · versão ainda não informada')).toBeInTheDocument()
  expect(screen.getByText('node --env-file-if-exists=.env conta/robo.mjs ligar')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('com 10 robôs orienta a desconectar um', async () => {
  api.POST = () => json(409, { codigo: 'conflito', detail: 'A conta já tem 10 robôs.' })
  await montar()
  await clicar('Gerar código')
  expect(screen.getByRole('alert')).toHaveTextContent('Você já tem 10 robôs. Desconecte um deles para gerar outro código.')
})

it('atualiza só com a tela aberta e a aba visível, sem pedidos sobrepostos', async () => {
  let responder: (resposta: Response) => void = () => {}
  api.GET = () =>
    new Promise<Response>((resolve) => {
      responder = resolve
    })
  const { unmount } = await montar()
  visibilidade('visible')
  await passar(INTERVALO_DA_LISTA - 1)
  expect(pedidos('GET')).toBe(1)
  responder(json(200, []))
  await passar()
  api.GET = () => json(200, [])
  await passar(60_000)
  expect(pedidos('GET')).toBe(7)
  visibilidade('hidden')
  await passar(60_000)
  expect(pedidos('GET')).toBe(7)
  visibilidade('visible')
  await passar()
  expect(pedidos('GET')).toBe(8)
  unmount()
  await passar(60_000)
  expect(pedidos('GET')).toBe(8)
})

it('não mostra nada da conta anterior, nem com a resposta atrasada', async () => {
  api.GET = () => json(200, [casa])
  await montar()
  await clicar('Gerar código')
  const pendentes: ((resposta: Response) => void)[] = []
  const atrasar = () => new Promise<Response>((resolve) => pendentes.push(resolve))
  api = { GET: atrasar, POST: atrasar, DELETE: atrasar }
  await passar(INTERVALO_DA_LISTA)
  await clicar('Gerar outro código')
  const remocao = useIntegracoes.getState().removerRobo('1')
  act(() => {
    useIntegracoes.getState().reiniciar()
    useLoja.getState().definirConta('b')
  })
  expect(screen.queryByText('K7QMR2XD')).not.toBeInTheDocument()
  expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  pendentes[0](json(200, [casa]))
  pendentes[1](codigo())
  pendentes[2](json(204))
  expect(await remocao).toBe(false)
  await passar()
  expect(useIntegracoes.getState()).toMatchObject({ robos: null, convite: null, erroDaLista: null, erroDoCodigo: null })
  expect(screen.queryByText('K7QMR2XD')).not.toBeInTheDocument()
})

it('com o relógio do computador adiantado, o código novo não nasce vencido', async () => {
  api.POST = () => json(201, { codigo: 'K7QMR2XD', expira_em: new Date(AGORA - 60_000).toISOString() })
  await montar()
  await clicar('Gerar código')
  expect(screen.getByText(/Vale por 10:00/)).toBeInTheDocument()
})

it('robô que já saiu da conta some da lista, mesmo com uma leitura antiga no caminho', async () => {
  api.GET = () => json(200, [casa])
  await montar()
  let responder: (resposta: Response) => void = () => {}
  api.GET = () =>
    new Promise<Response>((resolve) => {
      responder = resolve
    })
  await passar(INTERVALO_DA_LISTA)
  const antiga = responder
  api.DELETE = () => json(404, { detail: 'Robô não encontrado.' })
  await act(() => useIntegracoes.getState().removerRobo('1'))
  antiga(json(200, [casa]))
  await passar()
  expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
})

it('na demonstração continua o robô simulado, sem chamar a API', async () => {
  iniciarDemonstracao()
  await montar()
  await passar(60_000)
  await useIntegracoes.getState().listarRobos()
  await useIntegracoes.getState().gerarCodigo()
  await useIntegracoes.getState().removerRobo('1')
  expect(screen.getByText('Robô de candidatura')).toBeInTheDocument()
  expect(buscar).not.toHaveBeenCalled()
})
