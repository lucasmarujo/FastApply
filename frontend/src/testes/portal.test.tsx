import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { domMax, LazyMotion } from 'motion/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { request } from '@/api/cliente'
import { FormularioNova } from '@/componentes/FormularioNova'
import { BuscaCheia } from '@/componentes/mobile/BuscaCheia'
import { Modais } from '@/componentes/Modais'
import { iniciarDemonstracao } from '@/dados/exemplo'
import type { Candidatura } from '@/dominio/tipos'
import { useIntegracoes } from '@/estado/integracoes'
import { useLoja } from '@/estado/loja'
import { useRobo } from '@/estado/robo'
import { type Conta, useSessao } from '@/estado/sessao'
import { useTela } from '@/estado/tela'
import Candidaturas from '@/telas/Candidaturas'
import Hoje from '@/telas/Hoje'
import Perfil from '@/telas/Perfil'
import CandidaturasMobile from '@/telas/mobile/Candidaturas'

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 128,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, key: index, start: index * 128 })),
  }),
}))

const contaA: Conta = { id: 'a', usuario: 'ana', nome: 'Ana A', foto_url: null, criada_em: '2026-12-14T00:00:00Z' }
const contaB: Conta = { id: 'b', usuario: 'bia', nome: 'Bia B', foto_url: null, criada_em: '2026-12-14T00:00:00Z' }
const sessaoInicial = useSessao.getState()
const lojaInicial = useLoja.getState()
const integracoesInicial = useIntegracoes.getState()
const telaInicial = useTela.getState()
const json = (status: number, corpo?: unknown) => new Response(corpo === undefined ? null : JSON.stringify(corpo), { status })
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
const pagina = (dados: Candidatura[], numero = 1, total = dados.length, totalPaginas = 1) =>
  json(200, { dados, pagina: numero, limite: 20, quantidade: dados.length, total, totalPaginas })
const entrar = () => {
  useSessao.setState({ situacao: 'dentro', conta: contaA })
  useLoja.getState().definirConta('a')
}

function montar(ui: React.ReactNode) {
  return render(<LazyMotion features={domMax}>{ui}</LazyMotion>)
}

beforeEach(() => {
  localStorage.clear()
  useSessao.setState(sessaoInicial, true)
  useLoja.setState(lojaInicial, true)
  useIntegracoes.setState(integracoesInicial, true)
  useTela.setState(telaInicial, true)
  vi.stubGlobal('fetch', vi.fn<typeof fetch>())
})

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView = () => {}
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('modo autenticado e demonstração', () => {
  it('começa vazio e só carrega exemplo pela inicialização explícita', () => {
    expect(useLoja.getState()).toMatchObject({ candidaturas: [], entrevistas: [], fila: [], demonstracao: false, roboLigado: false })
    expect(useIntegracoes.getState().roboConectado).toBe(false)
    iniciarDemonstracao()
    expect(useLoja.getState()).toMatchObject({ demonstracao: true, roboLigado: true, perfil: { nome: 'Alex Moreira' } })
    expect(useLoja.getState().candidaturas.length).toBeGreaterThan(0)
    expect(useIntegracoes.getState().roboConectado).toBe(true)
  })

  it('isola o perfil por conta e limpa o estado ao sair e trocar de conta', async () => {
    const buscar = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', buscar)
    buscar.mockResolvedValueOnce(json(200, contaA))
    await useSessao.getState().carregar()
    expect(useLoja.getState()).toMatchObject({ contaId: 'a', perfil: { nome: '', cargo: '', tex: '' } })
    useLoja.getState().salvarPerfil({ nome: 'Perfil A', cargo: 'Dev', tex: 'A' })
    expect(JSON.parse(localStorage.getItem('fastapply:perfil:a') ?? '{}')).toMatchObject({ nome: 'Perfil A' })

    buscar.mockResolvedValueOnce(json(204))
    await useSessao.getState().sair()
    expect(useSessao.getState()).toMatchObject({ situacao: 'fora', conta: null })
    expect(useLoja.getState()).toMatchObject({ candidaturas: [], perfil: { nome: '', cargo: '', tex: '' }, demonstracao: false, roboLigado: false })

    buscar.mockResolvedValueOnce(json(200, contaB))
    await useSessao.getState().carregar()
    expect(useLoja.getState()).toMatchObject({ contaId: 'b', perfil: { nome: '', cargo: '', tex: '' } })
    expect(localStorage.getItem('fastapply:perfil:b')).toBeNull()
  })

  it('ao revalidar no foco, troca de conta limpa dados e perfil anteriores', async () => {
    localStorage.setItem('fastapply:perfil:a', JSON.stringify({ nome: 'Perfil A', cargo: 'Dev', tex: 'A' }))
    useSessao.setState({ situacao: 'dentro', conta: contaA })
    useLoja.getState().definirConta('a')
    expect(useLoja.getState().perfil.nome).toBe('Perfil A')
    const buscar = vi.fn<typeof fetch>().mockResolvedValueOnce(json(200, contaB))
    vi.stubGlobal('fetch', buscar)
    await useSessao.getState().revalidar()
    expect(useSessao.getState().conta).toEqual(contaB)
    expect(useLoja.getState()).toMatchObject({ contaId: 'b', perfil: { nome: '', cargo: '', tex: '' } })
  })

  it('ignora resposta atrasada depois de sair', async () => {
    let resolver: (resposta: Response) => void = () => {}
    const pendente = new Promise<Response>((resolve) => {
      resolver = resolve
    })
    const buscar = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', buscar)
    buscar.mockImplementationOnce(() => pendente)
    buscar.mockResolvedValueOnce(json(204))
    const carregando = useSessao.getState().carregar()
    await Promise.resolve()
    expect(buscar).toHaveBeenCalledTimes(1)
    await useSessao.getState().sair()
    resolver(json(200, contaA))
    await carregando
    expect(useSessao.getState()).toMatchObject({ situacao: 'fora', conta: null })
    expect(useLoja.getState().contaId).toBeNull()
  })

  it('401 em qualquer pedido encerra a sessão e limpa loja, filtros, modal e integrações', async () => {
    useSessao.setState({ situacao: 'dentro', conta: contaA })
    useLoja.getState().definirConta('a')
    useLoja.getState().salvarPerfil({ nome: 'Perfil A', cargo: 'Dev', tex: 'A' })
    useIntegracoes.setState({ roboConectado: true })
    useTela.getState().filtrarEtapa('triagem')
    useTela.getState().abrir({ tipo: 'nova' })
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValueOnce(json(401, { codigo: 'sessao_invalida' })))
    await expect(request('/v1/applications')).rejects.toMatchObject({ status: 401 })
    expect(useSessao.getState()).toMatchObject({ situacao: 'fora', conta: null })
    expect(useLoja.getState()).toMatchObject({ contaId: null, candidaturas: [], perfil: { nome: '' }, roboLigado: false, demonstracao: false })
    expect(useTela.getState()).toMatchObject({ modal: null, aberto: false, etapa: 'todas' })
    expect(useIntegracoes.getState().roboConectado).toBe(false)
  })

  it('robô simulado fica parado no modo autenticado', () => {
    useSessao.setState({ situacao: 'dentro', conta: contaA })
    useLoja.getState().definirConta('a')
    vi.useFakeTimers()
    renderHook(() => useRobo())
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(useLoja.getState().candidaturas).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('não lê o perfil legado automaticamente e importa só após confirmação', async () => {
    const legado = { nome: 'Pessoa Legado', cargo: 'Analista', tex: '\\section{Legado}' }
    localStorage.setItem('fastapply:perfil', JSON.stringify(legado))
    useSessao.setState({ situacao: 'dentro', conta: contaA })
    useLoja.setState({ contaId: 'a', demonstracao: false, perfil: { nome: '', cargo: '', tex: '' } })
    expect(useLoja.getState().perfil.nome).toBe('')
    const confirmar = vi.spyOn(window, 'confirm')
    montar(<Perfil />)
    const botao = screen.getByRole('button', { name: 'Importar o perfil salvo neste navegador' })

    confirmar.mockReturnValueOnce(false)
    await userEvent.click(botao)
    expect(confirmar).toHaveBeenLastCalledWith(expect.stringMatching(/outra pessoa/i))
    expect(screen.getByLabelText('Nome')).toHaveValue('')
    expect(localStorage.getItem('fastapply:perfil:a')).toBeNull()
    expect(localStorage.getItem('fastapply:perfil')).toBe(JSON.stringify(legado))

    confirmar.mockReturnValueOnce(true)
    await userEvent.click(botao)
    expect(await screen.findByDisplayValue('Pessoa Legado')).toBeInTheDocument()
    expect(screen.getByLabelText('Cargo que você busca')).toHaveValue('Analista')
    expect(JSON.parse(localStorage.getItem('fastapply:perfil:a') ?? '{}')).toEqual(legado)
    expect(localStorage.getItem('fastapply:perfil')).toBe(JSON.stringify(legado))
  })
})

describe('candidaturas da API', () => {
  it('mantém o quadro visível enquanto atualiza depois de mover', async () => {
    entrar()
    let concluir!: (resposta: Response) => void
    const atualizada = { ...real, etapa: 'triagem' as const, atualizadaEm: 20, historico: [...real.historico, { etapa: 'triagem' as const, em: 20 }] }
    vi.mocked(fetch)
      .mockResolvedValueOnce(pagina([real]))
      .mockResolvedValueOnce(json(200, atualizada))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            concluir = resolve
          }),
      )
    montar(<Candidaturas />)
    expect(await screen.findByText('Empresa Real')).toBeInTheDocument()
    await act(async () => {
      await useLoja.getState().mover(real.id, 'triagem')
    })
    expect(useLoja.getState().listaCandidaturas.estado).toBe('pronta')
    expect(screen.getByText('Empresa Real')).toBeInTheDocument()
    await act(async () => concluir(pagina([atualizada])))
  })

  it('agrupa a digitação em uma consulta após 300 ms de pausa', async () => {
    entrar()
    const buscar = vi.mocked(fetch).mockResolvedValue(pagina([real]))
    montar(<Candidaturas />)
    expect(await screen.findByText('Empresa Real')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar empresa ou cargo' }), 'desenvolvedor')
    await waitFor(() => expect(buscar).toHaveBeenCalledTimes(2))
    expect(String(buscar.mock.calls[1][0])).toContain('busca=desenvolvedor')
  })

  it('mostra dados reais e aderência nula no mobile', async () => {
    entrar()
    vi.mocked(fetch).mockResolvedValueOnce(pagina([real], 1, 22, 2))
    montar(<CandidaturasMobile />)
    expect(await screen.findByText('Empresa Real')).toBeInTheDocument()
    expect(screen.getByText(/Sem avaliação/)).toBeInTheDocument()
    expect(screen.getByText('Contagens das etapas nesta página')).toBeInTheDocument()
  })

  it('mostra carregamento, erro, nova tentativa e o vazio com ação de cadastro em Hoje', async () => {
    entrar()
    const buscar = vi.mocked(fetch).mockResolvedValueOnce(json(503)).mockResolvedValueOnce(pagina([]))
    montar(<Hoje />)
    expect(screen.getByRole('status')).toHaveTextContent('Carregando candidaturas')
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar')
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Você ainda não tem candidaturas.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Nova candidatura' }))
    expect(useTela.getState().modal).toEqual({ tipo: 'nova' })
    expect(buscar.mock.calls[0][0]).toBe(buscar.mock.calls[1][0])
  })

  it('mostra os dados reais no quadro e pagina e filtra no servidor', async () => {
    entrar()
    const buscar = vi.mocked(fetch)
    buscar
      .mockResolvedValueOnce(pagina([real], 1, 22, 2))
      .mockResolvedValueOnce(pagina([{ ...real, id: 'app-b', empresa: 'Página Dois' }], 2, 22, 2))
      .mockResolvedValueOnce(pagina([]))
    montar(<Candidaturas />)
    expect(await screen.findByText('Empresa Real')).toBeInTheDocument()
    expect(screen.getByText('Sem avaliação')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Próxima' }))
    expect(await screen.findByText('Página Dois')).toBeInTheDocument()
    expect(buscar.mock.calls[1][0]).toEqual(expect.stringContaining('pagina=2'))
    await userEvent.selectOptions(screen.getByLabelText('Plataforma'), 'LinkedIn')
    expect(await screen.findByText('Nenhuma candidatura corresponde aos filtros.')).toBeInTheDocument()
    const url = String(buscar.mock.calls[2][0])
    expect(url).toContain('plataforma=LinkedIn')
    expect(url).toContain('pagina=1')
  })

  it('corrige a página mobile quando o total diminui', async () => {
    entrar()
    const buscar = vi.mocked(fetch)
    buscar
      .mockResolvedValueOnce(pagina([real], 1, 21, 2))
      .mockResolvedValueOnce(pagina([], 2, 1, 1))
      .mockResolvedValueOnce(pagina([real], 1, 1, 1))
    montar(<CandidaturasMobile />)
    expect(await screen.findByText('Página 1 de 2')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Próxima' }))
    await waitFor(() => expect(buscar.mock.calls.length).toBeGreaterThanOrEqual(3))
    expect(String(buscar.mock.calls.at(-1)?.[0])).toContain('pagina=1')
    expect(useLoja.getState().listaCandidaturas.totalPaginas).toBe(1)
  })

  it('consulta a busca mobile na API após 300 ms', async () => {
    entrar()
    const buscar = vi.mocked(fetch).mockResolvedValue(pagina([real]))
    montar(
      <>
        <CandidaturasMobile />
        <BuscaCheia />
      </>,
    )
    await userEvent.click(screen.getByRole('button', { name: /Buscar:.*Empresa ou cargo/ }))
    await userEvent.type(await screen.findByPlaceholderText('Empresa, cargo ou tela'), 'Engenharia')
    await waitFor(() => expect(buscar.mock.calls.some(([url]) => String(url).includes('busca=Engenharia'))).toBe(true), { timeout: 1000 })
  })

  it('a busca mobile acha candidatura de outra página sem trocar a lista da tela', async () => {
    entrar()
    const longe = { ...real, id: 'app-longe', empresa: 'Empresa Distante' }
    const buscar = vi.mocked(fetch).mockImplementation(async (url, opcoes) => {
      if (opcoes?.method === 'PATCH')
        return json(200, { ...longe, etapa: 'triagem', atualizadaEm: 20, historico: [...longe.historico, { etapa: 'triagem', em: 20 }] })
      return String(url).includes('busca=') ? pagina([longe]) : pagina([real], 1, 21, 2)
    })
    montar(
      <>
        <CandidaturasMobile />
        <BuscaCheia />
        <Modais />
      </>,
    )
    expect(await screen.findByText('21 no resultado, 1 nesta página')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Buscar:.*Empresa ou cargo/ }))
    await userEvent.type(await screen.findByPlaceholderText('Empresa, cargo ou tela'), 'Distante')
    await userEvent.click(await screen.findByRole('option', { name: /Empresa Distante/ }, { timeout: 2000 }))
    await waitFor(() => expect(screen.queryByPlaceholderText('Empresa, cargo ou tela')).not.toBeInTheDocument())

    expect(buscar.mock.calls.filter(([url]) => String(url).includes('busca='))).toHaveLength(1)
    expect(useLoja.getState().candidaturas).toEqual([real])
    expect(useLoja.getState().listaCandidaturas).toEqual({ estado: 'pronta', total: 21, totalPaginas: 2 })
    expect(await screen.findByRole('heading', { name: 'Empresa Distante' })).toBeInTheDocument()

    await act(async () => {
      expect(await useLoja.getState().mover('app-longe', 'triagem')).toBe(true)
    })
    expect(useLoja.getState().encontradas[0].etapa).toBe('triagem')
    expect(buscar.mock.calls.filter(([url]) => String(url).includes('busca='))).toHaveLength(1)
  })

  it('em conflito, relê a candidatura achada pela busca que está fora da lista', async () => {
    entrar()
    const longe = { ...real, id: 'app-longe' }
    useLoja.setState({ encontradas: [longe] })
    vi.mocked(fetch).mockImplementation(async (_url, opcoes) =>
      opcoes?.method === 'PATCH' ? json(409, {}) : json(200, { ...longe, etapa: 'oferta', atualizadaEm: 30 }),
    )
    expect(await useLoja.getState().mover('app-longe', 'triagem')).toBe(false)
    await waitFor(() => expect(useLoja.getState().encontradas[0]).toMatchObject({ etapa: 'oferta', atualizadaEm: 30 }))
  })

  it('avisa quando a busca falha, mantém a lista e descarta o resultado ao trocar de conta', async () => {
    entrar()
    useLoja.setState({ candidaturas: [real] })
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('rede'))
    await useLoja.getState().buscarCandidaturas('Real', new AbortController().signal)
    expect(useLoja.getState()).toMatchObject({ candidaturas: [real], aviso: { texto: 'Não foi possível buscar as candidaturas. Tente de novo.' } })

    let responder = (_resposta: Response) => {}
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise((resolve) => {
        responder = resolve
      }),
    )
    const busca = useLoja.getState().buscarCandidaturas('Real', new AbortController().signal)
    useLoja.getState().definirConta('b')
    responder(pagina([real]))
    await busca
    expect(useLoja.getState().encontradas).toEqual([])
  })

  it('repete a chave ao tentar o mesmo cadastro após erro e fecha só depois da resposta', async () => {
    entrar()
    useTela.getState().abrir({ tipo: 'nova' })
    const buscar = vi.mocked(fetch).mockRejectedValueOnce(new TypeError('rede')).mockResolvedValueOnce(json(201, real))
    montar(<FormularioNova />)
    await userEvent.type(screen.getByLabelText('Empresa'), real.empresa)
    await userEvent.type(screen.getByLabelText('Cargo'), real.cargo)
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(useTela.getState().aberto).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    await waitFor(() => expect(useTela.getState().aberto).toBe(false))
    const chaves = buscar.mock.calls.map(([, opcoes]) => new Headers(opcoes?.headers).get('Idempotency-Key'))
    expect(chaves[0]).toBeTruthy()
    expect(chaves[0]).toBe(chaves[1])
  })

  it('carrega a etapa persistida depois de reiniciar e desfaz a última mudança pelo momento da API', async () => {
    entrar()
    let salva = real
    const buscar = vi.mocked(fetch).mockImplementation(async (url, opcoes) => {
      if (opcoes?.method === 'PATCH') {
        expect(JSON.parse(String(opcoes.body))).toEqual({ etapa: 'triagem', atualizadaEm: 10 })
        salva = { ...real, etapa: 'triagem', atualizadaEm: 20, historico: [...real.historico, { etapa: 'triagem', em: 20 }] }
        return json(200, salva)
      }
      if (opcoes?.method === 'DELETE') {
        expect(url).toEqual(expect.stringContaining('/app-a/stages/20'))
        salva = real
        return json(200, salva)
      }
      return pagina([salva])
    })
    const loja = useLoja.getState()
    await loja.listarCandidaturas({ pagina: 1 })
    expect(await loja.mover(real.id, 'triagem')).toBe(true)
    expect(buscar).toHaveBeenCalledWith(expect.stringContaining('/stage'), expect.objectContaining({ method: 'PATCH' }))
    const desfazer = useLoja.getState().aviso?.desfazer
    expect(desfazer).toBeDefined()
    await desfazer?.()
    await waitFor(() => expect(useLoja.getState().candidaturas[0]?.etapa).toBe('enviada'))
    await loja.mover(real.id, 'triagem')
    loja.limpar()
    entrar()
    await loja.listarCandidaturas({ pagina: 1 })
    expect(useLoja.getState().candidaturas[0]?.etapa).toBe('triagem')
  })

  it('não aplica resposta atrasada da conta anterior ou de filtro substituído', async () => {
    entrar()
    let resolver!: (r: Response) => void
    const buscar = vi
      .mocked(fetch)
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolver = resolve
          }),
      )
      .mockResolvedValueOnce(pagina([{ ...real, id: 'b', empresa: 'Conta B' }]))
    const loja = useLoja.getState()
    const anterior = loja.listarCandidaturas({ busca: 'antiga' })
    loja.definirConta('b')
    await loja.listarCandidaturas({ busca: 'nova' })
    resolver(json(401, { codigo: 'sem_sessao' }))
    await anterior
    expect(buscar.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(useLoja.getState().candidaturas.map((c) => c.empresa)).toEqual(['Conta B'])
  })

  it('consulta a versão atual em conflito e não anuncia uma mudança que não foi salva', async () => {
    entrar()
    const atual = { ...real, etapa: 'oferta' as const, atualizadaEm: 30 }
    vi.mocked(fetch)
      .mockResolvedValueOnce(pagina([real]))
      .mockResolvedValueOnce(json(409))
      .mockResolvedValueOnce(pagina([atual]))
    const loja = useLoja.getState()
    await loja.listarCandidaturas({ pagina: 1 })
    expect(await loja.mover(real.id, 'triagem')).toBe(false)
    await waitFor(() => expect(useLoja.getState().candidaturas[0]?.etapa).toBe('oferta'))
    expect(useLoja.getState().aviso).toEqual({ texto: 'A candidatura mudou. Confira a etapa atualizada.' })
  })
})
