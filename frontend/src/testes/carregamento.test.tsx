import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import { TelaSobDemanda } from '@/componentes/TelaSobDemanda'
import { irPara } from '@/estado/rota'

vi.mock('@/estado/sessao', () => ({
  useSessao: Object.assign(() => true, { getState: () => ({ carregar: vi.fn() }) }),
}))
vi.mock('@/estado/robo', () => ({ useRobo: vi.fn() }))
vi.mock('@/componentes/Modais', () => ({ Modais: () => null }))
vi.mock('@/componentes/Avisos', () => ({ Avisos: () => null }))
vi.mock('@/telas/Hoje', () => {
  throw new Error('Falha simulada ao baixar Hoje')
})
vi.mock('@/telas/Agenda', () => ({ default: () => <h1>Minha agenda</h1> }))

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  location.hash = ''
})

it('mostra o skeleton enquanto a tela baixa e o remove quando abre', async () => {
  let concluir: (modulo: { default: () => React.ReactNode }) => void = () => {}
  const modulo = new Promise<{ default: () => React.ReactNode }>((resolve) => {
    concluir = resolve
  })
  render(<TelaSobDemanda carregar={() => modulo} repetir={vi.fn()} />)
  expect(screen.getByRole('status')).toHaveTextContent('Carregando tela')
  await act(async () => concluir({ default: () => <h1>Minha tela</h1> }))
  expect(screen.getByRole('heading', { name: 'Minha tela' })).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('usa a entrada alternativa mesmo quando o import original continua rejeitado', async () => {
  const carregar = vi.fn().mockRejectedValue(new TypeError('Importing a module script failed.'))
  const repetir = vi.fn().mockResolvedValue({ default: () => <h1>Tela recuperada</h1> })
  render(<TelaSobDemanda carregar={carregar} repetir={repetir} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abrir esta tela')
  await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByRole('heading', { name: 'Tela recuperada' })).toBeVisible()
  expect(carregar).toHaveBeenCalledTimes(1)
  expect(repetir).toHaveBeenCalledTimes(1)
})

it('mantém a opção de recarga se a entrada alternativa também falhar', async () => {
  const carregar = vi.fn().mockRejectedValue(new TypeError('Sem rede'))
  const repetir = vi.fn().mockRejectedValue(new TypeError('Dependência indisponível'))
  render(<TelaSobDemanda carregar={carregar} repetir={repetir} />)
  await userEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByRole('button', { name: 'Recarregar página' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
})

it('oferece recarregar a página quando o deploy mudou', async () => {
  const entrada = document.createElement('script')
  entrada.type = 'module'
  entrada.src = '/assets/index-antigo.js'
  document.head.append(entrada)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<script type="module" src="/assets/index-novo.js"></script>')))
  try {
    const repetir = vi.fn()
    render(<TelaSobDemanda carregar={vi.fn().mockRejectedValue(new TypeError('Chunk indisponível'))} repetir={repetir} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('button', { name: 'Recarregar página' })).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('Uma nova versão do portal está disponível')
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument()
    expect(repetir).not.toHaveBeenCalled()
  } finally {
    entrada.remove()
  }
})

it('mantém a navegação e o topo montados quando uma tela falha', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({ matches: true, media, addEventListener() {}, removeEventListener() {} }))
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: vi.fn(), configurable: true })
  irPara('hoje')
  render(<App />)
  const principal = within(screen.getByRole('main'))
  expect(await principal.findByRole('alert')).toBeVisible()
  const [lateral] = screen.getAllByRole('navigation', { name: 'Principal' })
  const topo = screen.getByRole('banner')
  await userEvent.click(within(lateral).getByRole('link', { name: /Agenda/ }))
  expect(await principal.findByRole('heading', { name: 'Minha agenda' })).toBeVisible()
  expect(principal.queryByRole('alert')).not.toBeInTheDocument()
  expect(lateral).toBeInTheDocument()
  expect(topo).toBeInTheDocument()
})
