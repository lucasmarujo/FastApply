import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { domMax, LazyMotion } from 'motion/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { request } from '@/api/cliente'
import { iniciarDemonstracao } from '@/dados/exemplo'
import { useIntegracoes } from '@/estado/integracoes'
import { useLoja } from '@/estado/loja'
import { useRobo } from '@/estado/robo'
import { type Conta, useSessao } from '@/estado/sessao'
import { useTela } from '@/estado/tela'
import Perfil from '@/telas/Perfil'

const contaA: Conta = { id: 'a', usuario: 'ana', nome: 'Ana A', foto_url: null, criada_em: '2026-12-14T00:00:00Z' }
const contaB: Conta = { id: 'b', usuario: 'bia', nome: 'Bia B', foto_url: null, criada_em: '2026-12-14T00:00:00Z' }
const sessaoInicial = useSessao.getState()
const lojaInicial = useLoja.getState()
const integracoesInicial = useIntegracoes.getState()
const telaInicial = useTela.getState()
const json = (status: number, corpo?: unknown) => new Response(corpo === undefined ? null : JSON.stringify(corpo), { status })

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

  it('robô simulado fica parado e mutações ficam indisponíveis no modo autenticado', () => {
    useSessao.setState({ situacao: 'dentro', conta: contaA })
    useLoja.getState().definirConta('a')
    vi.useFakeTimers()
    renderHook(() => useRobo())
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(useLoja.getState().candidaturas).toEqual([])
    useLoja.getState().adicionar({ empresa: 'X', cargo: 'Y', plataforma: 'LinkedIn' })
    expect(useLoja.getState().candidaturas).toEqual([])
    expect(useLoja.getState().aviso?.texto).toBe('Ainda não disponível')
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
