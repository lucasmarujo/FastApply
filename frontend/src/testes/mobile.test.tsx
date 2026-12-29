import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import { iniciarDemonstracao } from '@/dados/exemplo'
import { useIntegracoes } from '@/estado/integracoes'
import { useLoja } from '@/estado/loja'
import { irPara, ROTAS, type Rota } from '@/estado/rota'
import { useTela } from '@/estado/tela'
import { semanasAte } from '@/telas/mobile/Agenda'

iniciarDemonstracao()
const inicial = useLoja.getState()
const integracoes = useIntegracoes.getState()
const conta = { id: '1', usuario: 'pessoa', nome: 'Pessoa Demo', foto_url: null, criada_em: '2026-01-01T00:00:00Z' }
const ESPERA = { timeout: 5000 }

/** Abre o portal com a largura de um celular: a consulta do desktop não bate. */
async function abrir(rota: Rota, titulo: string | RegExp) {
  vi.stubEnv('VITE_DEMONSTRACAO', 'true')
  location.hash = rota
  render(<App />)
  return screen.findByRole('heading', { level: 1, name: titulo }, ESPERA)
}

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo
  HTMLElement.prototype.showPopover = () => {}
  HTMLElement.prototype.hidePopover = () => {}
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  window.matchMedia = ((media: string) => ({
    matches: media.includes('prefers-reduced-motion'),
    media,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
})
beforeEach(() => {
  history.replaceState(null, '', '/')
  localStorage.clear()
  useLoja.setState(inicial, true)
  useIntegracoes.setState(integracoes, true)
  useTela.setState({ modal: null, aberto: false, etapa: 'todas', irParaPendencias: false })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(conta)),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('entrar no mobile', () => {
  it('sem sessão mostra a entrada e o motivo da recusa', async () => {
    history.replaceState(null, '', '/?erro_login=cancelado')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    )
    render(<App />)
    expect(await screen.findByRole('link', { name: 'Entrar com Discord' })).toHaveAttribute('href', '/v1/auth/discord')
    expect(screen.getByRole('alert')).toHaveTextContent('Você cancelou a entrada no Discord.')
    expect(location.search).toBe('')
  })
  it('com a API fora do ar deixa tentar de novo', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new TypeError('rede'))
        .mockResolvedValue(new Response(null, { status: 401 })),
    )
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para falar com o servidor.')
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('link', { name: 'Entrar com Discord' })).toBeInTheDocument()
  })
})

describe('navegação do mobile', () => {
  it('Hoje tem só a logo e a conta no topo, e a conta leva à busca e à nova candidatura', async () => {
    await abrir('hoje', /Seu robô/)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nova candidatura' })).not.toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Alex Moreira, abrir menu da conta' }))
    expect(screen.getByRole('menuitem', { name: 'Buscar' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Nova candidatura' }))
    expect(useTela.getState()).toMatchObject({ aberto: true, modal: { tipo: 'nova' } })
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(within(screen.getByRole('main')).getByRole('button', { name: 'Alex Moreira, abrir menu da conta' })).toHaveFocus()
  })
  it.each<[Rota, string]>([
    ['mentor', 'Mentor IA'],
    ['analises', 'Análises'],
    ['integracoes', 'Integrações'],
    ['dados', 'Seus dados'],
  ])('%s troca a barra de abas pelo voltar', async (rota, titulo) => {
    await abrir(rota, titulo)
    expect(screen.queryByRole('navigation', { name: 'Abas' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Voltar para o Perfil' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Perfil' }, ESPERA)).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Abas' })).toBeInTheDocument()
  })
  it('o Perfil leva para as quatro telas sem aba', async () => {
    await abrir('perfil', 'Perfil')
    const atalhos = within(screen.getByRole('navigation', { name: 'Atalhos' })).getAllByRole('link')
    expect(atalhos.map((a) => a.getAttribute('href'))).toEqual(['#mentor', '#analises', '#integracoes', '#dados'])
  })
})

describe('busca em tela cheia', () => {
  const abrirBusca = async () => {
    await abrir('candidaturas', 'Candidaturas')
    await userEvent.click(screen.getByRole('button', { name: /Empresa ou cargo/ }))
    return screen.findByRole('dialog', { name: 'Busca' })
  }
  const fechou = () => waitFor(() => expect(screen.queryByRole('dialog', { name: 'Busca' })).not.toBeInTheDocument())

  it('fecha com Esc e devolve o foco', async () => {
    await abrirBusca()
    expect(screen.getByRole('combobox')).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await fechou()
    expect(location.hash).toBe('#candidaturas')
    await waitFor(() => expect(screen.getByRole('button', { name: /Empresa ou cargo/ })).toHaveFocus())
  })
  it('fecha com o voltar do aparelho sem sair da tela', async () => {
    await abrirBusca()
    act(() => history.back())
    await fechou()
    expect(location.hash).toBe('#candidaturas')
  })
  it('vai para a tela escolhida, e o voltar cai na tela de antes', async () => {
    await abrirBusca()
    await userEvent.type(screen.getByRole('combobox'), 'integracoes')
    await userEvent.click(screen.getByRole('option', { name: 'Integrações' }))
    await fechou()
    expect(location.hash).toBe('#integracoes')
    act(() => history.back())
    await waitFor(() => expect(location.hash).toBe('#candidaturas'))
    await fechou()
  })
  it('acha a tela Seus dados, que só existe no mobile', async () => {
    await abrirBusca()
    await userEvent.type(screen.getByRole('combobox'), 'seus dados')
    await userEvent.click(screen.getByRole('option', { name: 'Seus dados' }))
    await fechou()
    expect(location.hash).toBe('#dados')
  })
  it('Ctrl+K abre a busca, mas não por trás de um modal', async () => {
    await abrir('candidaturas', 'Candidaturas')
    act(() => useTela.getState().abrir({ tipo: 'nova' }))
    await screen.findByRole('dialog')
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(await screen.findByRole('dialog', { name: 'Busca' })).toBeInTheDocument()
  })
  it('abre a candidatura escolhida', async () => {
    await abrirBusca()
    const [primeira] = useLoja.getState().candidaturas
    await userEvent.click(screen.getAllByRole('option')[0])
    await fechou()
    expect(useTela.getState()).toMatchObject({ aberto: true, modal: { tipo: 'candidatura', id: primeira.id } })
  })
  it('fechar o detalhe devolve o foco a quem abriu a busca', async () => {
    await abrirBusca()
    await userEvent.click(screen.getAllByRole('option')[0])
    await fechou()
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Empresa ou cargo/ })).toHaveFocus()
  })
  it('avisa quando não acha candidatura e mantém os atalhos', async () => {
    await abrirBusca()
    await userEvent.type(screen.getByRole('combobox'), 'zzzzz')
    expect(screen.getByText('Nenhuma candidatura com esse nome.')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Agenda' })).toBeInTheDocument()
  })
})

describe('telas do mobile', () => {
  it('a etapa filtra e, tocada de novo, volta a mostrar todas', async () => {
    await abrir('candidaturas', 'Candidaturas')
    const triagem = screen.getByRole('button', { name: /^Triagem/ })
    await userEvent.click(triagem)
    expect(triagem).toHaveAttribute('aria-pressed', 'true')
    expect(useTela.getState().etapa).toBe('triagem')
    await userEvent.click(triagem)
    expect(useTela.getState().etapa).toBe('todas')
  })
  it('a fila envia e pula, e fica limpa no fim', async () => {
    await abrir('fila', 'Fila do robô')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar agora' }))
    expect(useLoja.getState().fila).toHaveLength(inicial.fila.length - 1)
    await userEvent.click(screen.getByRole('button', { name: 'Pular esta vaga' }))
    expect(useLoja.getState().fila).toHaveLength(inicial.fila.length - 2)
    act(() => useLoja.setState({ fila: [] }))
    expect(screen.getByText('A fila está limpa')).toBeInTheDocument()
  })
  it('resolver o captcha mostra as vagas paradas e leva até elas na fila', async () => {
    await abrir('hoje', /Seu robô/)
    await userEvent.click(screen.getByRole('button', { name: 'Resolver' }))
    const folha = within(screen.getByRole('dialog', { name: 'Precisa de você' }))
    for (const p of inicial.pendencias) expect(folha.getByText(p.empresa)).toBeInTheDocument()
    await userEvent.click(folha.getByRole('button', { name: 'Resolver na fila' }))
    expect(useTela.getState().aberto).toBe(false)
    expect(await screen.findByText('Pararam no captcha', undefined, ESPERA)).toBeInTheDocument()
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    expect(useTela.getState().irParaPendencias).toBe(false)
  })
  it('a conta com login vencido abre o conserto, e a ativa abre o limite', async () => {
    await abrir('integracoes', 'Integrações')
    await userEvent.click(screen.getByRole('button', { name: /Gupy/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Já entrei' }))
    expect(screen.queryByText('Login venceu')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /LinkedIn/ }))
    const { teto } = useIntegracoes.getState().contas.LinkedIn
    await userEvent.click(within(screen.getByRole('group', { name: 'Limite por dia: LinkedIn' })).getByRole('button', { name: 'Diminuir' }))
    expect(useIntegracoes.getState().contas.LinkedIn.teto).toBe(teto - 1)
  })
  it('escolher um dia mostra só as conversas dele', async () => {
    await abrir('agenda', 'Agenda')
    expect(screen.getByRole('region', { name: 'Próxima conversa' })).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: /tem conversa$/ })[0])
    expect(screen.queryByRole('region', { name: 'Próxima conversa' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver todos os dias' }))
    expect(screen.getByRole('region', { name: 'Próxima conversa' })).toBeInTheDocument()
  })
  it('o mentor responde', async () => {
    await abrir('mentor', 'Mentor IA')
    await userEvent.click(screen.getByRole('button', { name: 'Quais são meus maiores gaps?' }))
    expect(await screen.findByText(/Seus maiores gaps/, undefined, ESPERA)).toBeInTheDocument()
  })
  it('Seus dados salva o perfil', async () => {
    await abrir('dados', 'Seus dados')
    await userEvent.type(screen.getByLabelText('Nome'), ' Silva')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(useLoja.getState().perfil.nome).toBe(`${inicial.perfil.nome} Silva`)
  })
})

describe('detalhe, desconectar e carregando', () => {
  it('o detalhe abre a vaga no site dela, em outra aba, e arquiva', async () => {
    await abrir('candidaturas', 'Candidaturas')
    const c = useLoja.getState().candidaturas.find((x) => x.plataforma === 'LinkedIn' && !x.arquivada)
    if (!c) throw new Error('faltou exemplo do LinkedIn')
    act(() => useTela.getState().abrir({ tipo: 'candidatura', id: c.id }))
    const link = await screen.findByRole('link', { name: 'Buscar a vaga' }, ESPERA)
    const endereco = new URL(link.getAttribute('href') ?? '')
    expect(endereco.host).toBe('www.linkedin.com')
    expect(endereco.searchParams.get('keywords')).toBe(`${c.empresa} ${c.cargo}`)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    await userEvent.click(screen.getByRole('button', { name: 'Arquivar' }))
    expect(useLoja.getState().candidaturas.find((x) => x.id === c.id)?.arquivada).toBe(true)
    expect(useTela.getState().aberto).toBe(false)
    // O jsdom não abre popover, então o aviso conta como escondido.
    await userEvent.click(screen.getByRole('button', { name: 'Desfazer', hidden: true }))
    expect(useLoja.getState().candidaturas.find((x) => x.id === c.id)?.arquivada).toBe(false)
    await waitFor(() => expect(screen.queryByText('Candidatura arquivada')).not.toBeInTheDocument())
  })
  it('a nova candidatura abre numa folha, pede os campos e adiciona', async () => {
    await abrir('candidaturas', 'Candidaturas')
    act(() => useTela.getState().abrir({ tipo: 'nova' }))
    const folha = within(await screen.findByRole('dialog', { name: 'Nova candidatura' }, ESPERA))
    expect(folha.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument()
    await userEvent.click(folha.getByRole('button', { name: 'Adicionar' }))
    expect(folha.getByText('Escreva o cargo.')).toBeInTheDocument()
    await userEvent.type(folha.getByLabelText('Empresa'), 'Empresa Nova')
    await userEvent.type(folha.getByLabelText('Cargo'), 'Dev')
    await userEvent.click(folha.getByRole('button', { name: 'Adicionar' }))
    expect(useLoja.getState().candidaturas[0]).toMatchObject({ empresa: 'Empresa Nova', cargo: 'Dev', plataforma: 'LinkedIn' })
    expect(useTela.getState().aberto).toBe(false)
    act(() => useTela.getState().abrir({ tipo: 'nova' }))
    // Um botão só: a alça, que fecha com toque e com teclado.
    const alca = screen.getByRole('button', { name: 'Fechar' })
    alca.focus()
    await userEvent.keyboard('{Enter}')
    expect(useTela.getState().aberto).toBe(false)
  })
  it('desconectar o robô pede certeza num diálogo', async () => {
    await abrir('integracoes', 'Integrações')
    const pedir = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Desconectar' }))
      return within(screen.getByRole('dialog', { name: 'Desconectar o robô?' }))
    }
    await userEvent.click((await pedir()).getByRole('button', { name: 'Deixar ligado' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(useIntegracoes.getState().roboConectado).toBe(true)
    await userEvent.click((await pedir()).getByRole('button', { name: 'Desconectar' }))
    expect(useIntegracoes.getState().roboConectado).toBe(false)
    expect(screen.getByText('Conecte seu robô')).toBeInTheDocument()
  })
  it.each(ROTAS)('%s tem o próprio esqueleto', (rota) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    )
    location.hash = rota
    const { container } = render(<App />)
    expect(screen.getByRole('status')).toHaveTextContent('Carregando...')
    expect(container.querySelector(`[data-carregando="${rota}"]`)).toBeInTheDocument()
    // Sempre há uma saída: a barra de abas ou o voltar.
    const temAba = screen.queryByRole('navigation', { name: 'Abas' }) !== null
    expect(screen.queryByRole('button', { name: 'Voltar para o Perfil' }) !== null).toBe(!temAba)
  })
  it('mostra o esqueleto até a conta responder', async () => {
    let responder = (_: Response) => {}
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((ok) => (responder = ok))),
    )
    render(<App />)
    expect(screen.getByRole('status')).toHaveTextContent('Carregando...')
    expect(screen.queryByRole('region', { name: 'Entrar' })).not.toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Abas' })).toBeInTheDocument()
    await act(async () => responder(Response.json(conta)))
    expect(await screen.findByRole('heading', { level: 1, name: 'Hoje' }, ESPERA)).toBeInTheDocument()
  })
})

describe('semanas da agenda', () => {
  it('vão de segunda a domingo até a semana da última conversa', () => {
    const sexta = new Date(2026, 11, 18, 10).getTime()
    expect(semanasAte(sexta, sexta)).toHaveLength(1)
    const semanas = semanasAte(new Date(2026, 11, 28, 15).getTime(), sexta)
    expect(semanas).toHaveLength(3)
    expect(new Date(semanas[0][0]).getDate()).toBe(14)
    expect(semanas.every((s) => new Date(s[0]).getDay() === 1 && new Date(s[6]).getDay() === 0)).toBe(true)
  })
})

it('a rota muda a tela sem recarregar', async () => {
  await abrir('hoje', /Seu robô/)
  act(() => irPara('agenda'))
  expect(await screen.findByRole('heading', { level: 1, name: 'Agenda' }, ESPERA)).toBeInTheDocument()
})
