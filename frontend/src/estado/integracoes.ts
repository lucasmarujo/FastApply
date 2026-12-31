import { create } from 'zustand'
import { ApiError, apiErrorMessage } from '@/api/cliente'
import { desconectarRobo, gerarCodigoDoRobo, listarRobos, type Robo } from '@/api/robos'
import { type ContaDoRobo, type Contas, TETO_SEGURO } from '@/dominio/robo'
import { useLoja } from './loja'

export const LEMBRETES = ['10', '30', '60'] as const
export type Lembrete = (typeof LEMBRETES)[number]

/** O prazo do contrato, contado da chegada do código: com o relógio do computador errado, `expira_em` erraria junto. */
const VALIDADE_DO_CODIGO = 10 * 60_000

type Google = { conectado: boolean; enviarEntrevistas: boolean; lerConvites: boolean; lembrete: Lembrete; sincronizadoEm: number | null }

/** O código em uso e os robôs que já existiam quando ele foi gerado. Só em memória: nunca vai para o navegador nem para log. */
type Convite = { codigo: string; expiraEm: number; conhecidos: string[] }

/** Os robôs de verdade da conta. A demonstração não usa nada daqui. */
type RobosDaConta = {
  /** null até a primeira lista chegar */
  robos: Robo[] | null
  erroDaLista: string | null
  convite: Convite | null
  gerando: boolean
  erroDoCodigo: string | null
  erroAoDesconectar: { id: string; texto: string } | null
}

type Integracoes = RobosDaConta & {
  listarRobos(): Promise<void>
  gerarCodigo(): Promise<void>
  removerRobo(id: string): Promise<boolean>
  roboConectado: boolean
  ultimoSinal: number
  contas: Contas
  google: Google
  ativarDemonstracao(): void
  reiniciar(): void
  conectarRobo(): void
  desconectarRobo(): void
  receberSinal(): void
  religarConta(conta: ContaDoRobo): void
  mudarTeto(conta: ContaDoRobo, teto: number): void
  conectarGoogle(): void
  desconectarGoogle(): void
  ajustarGoogle(mudanca: Partial<Pick<Google, 'enviarEntrevistas' | 'lerConvites' | 'lembrete'>>): void
  sincronizarGoogle(): void
}

const GOOGLE_DESLIGADO: Google = { conectado: false, enviarEntrevistas: true, lerConvites: false, lembrete: '30', sincronizadoEm: null }
const CONTAS_DESLIGADAS: Contas = { LinkedIn: { logada: false, teto: TETO_SEGURO }, Gupy: { logada: false, teto: TETO_SEGURO } }
const CONTAS_DEMO: Contas = { LinkedIn: { logada: true, teto: TETO_SEGURO }, Gupy: { logada: false, teto: TETO_SEGURO } }
const SEM_ROBOS: RobosDaConta = { robos: null, erroDaLista: null, convite: null, gerando: false, erroDoCodigo: null, erroAoDesconectar: null }
const ESTADO_INICIAL = { roboConectado: false, ultimoSinal: 0, contas: CONTAS_DESLIGADAS, google: GOOGLE_DESLIGADO, ...SEM_ROBOS }
const avisar = (texto: string) => useLoja.getState().avisar({ texto })

/** Aborta na troca de conta, para a resposta atrasada de uma não aparecer na outra. */
let escopoConta = new AbortController()
let consulta: AbortController | null = null

function cancelarConsulta() {
  consulta?.abort()
  consulta = null
}

const contaReal = () => {
  const { contaId, demonstracao } = useLoja.getState()
  return !demonstracao && contaId !== null
}

export const useIntegracoes = create<Integracoes>((set, get) => ({
  ...ESTADO_INICIAL,

  ativarDemonstracao: () => set({ roboConectado: true, ultimoSinal: Date.now(), contas: CONTAS_DEMO, google: GOOGLE_DESLIGADO }),
  reiniciar() {
    escopoConta.abort()
    escopoConta = new AbortController()
    cancelarConsulta()
    set(ESTADO_INICIAL)
  },

  async listarRobos() {
    if (!contaReal() || consulta) return
    const pedido = new AbortController()
    consulta = pedido
    try {
      const robos = await listarRobos(pedido.signal)
      if (!Array.isArray(robos)) throw new Error('Resposta inválida da API')
      if (pedido.signal.aborted) return
      const { convite } = get()
      const chegou = convite !== null && robos.some((r) => !convite.conhecidos.includes(r.id))
      set({ robos, erroDaLista: null, ...(chegou && { convite: null }) })
      if (chegou) avisar('Robô conectado')
    } catch (erro) {
      if (!pedido.signal.aborted) set({ erroDaLista: apiErrorMessage(erro) })
    } finally {
      if (consulta === pedido) consulta = null
    }
  },

  async gerarCodigo() {
    const { robos, gerando } = get()
    // Sem a lista não dá para saber depois qual robô é o novo.
    if (!contaReal() || gerando || !robos) return
    const { signal } = escopoConta
    set({ gerando: true, erroDoCodigo: null })
    try {
      const { codigo } = await gerarCodigoDoRobo(signal)
      const expiraEm = Date.now() + VALIDADE_DO_CODIGO
      if (typeof codigo !== 'string') throw new Error('Resposta inválida da API')
      if (!signal.aborted) set({ gerando: false, convite: { codigo, expiraEm, conhecidos: (get().robos ?? robos).map((r) => r.id) } })
    } catch (erro) {
      if (signal.aborted) return
      const cheio = erro instanceof ApiError && erro.status === 409
      set({ gerando: false, erroDoCodigo: cheio ? 'Você já tem 10 robôs. Desconecte um deles para gerar outro código.' : apiErrorMessage(erro) })
    }
  },

  async removerRobo(id) {
    if (!contaReal()) return false
    const { signal } = escopoConta
    set({ erroAoDesconectar: null })
    try {
      await desconectarRobo(id, signal)
    } catch (erro) {
      if (signal.aborted) return false
      // 404: o robô já não está na conta.
      if (!(erro instanceof ApiError && erro.status === 404)) {
        set({ erroAoDesconectar: { id, texto: apiErrorMessage(erro) } })
        return false
      }
    }
    if (signal.aborted) return false
    // Uma lista pedida antes da remoção ainda traria o robô.
    cancelarConsulta()
    set(({ robos }) => ({ robos: robos?.filter((r) => r.id !== id) ?? null, erroDoCodigo: null }))
    avisar('Robô desconectado')
    void get().listarRobos()
    return true
  },

  conectarRobo() {
    if (!useLoja.getState().demonstracao) return avisar('Ainda não disponível')
    set({ roboConectado: true, ultimoSinal: Date.now() })
    avisar('Robô conectado')
  },
  desconectarRobo() {
    set({ roboConectado: false })
    avisar('Robô desconectado')
  },
  receberSinal: () => set({ ultimoSinal: Date.now() }),
  religarConta(conta) {
    set(({ contas }) => ({ contas: { ...contas, [conta]: { ...contas[conta], logada: true } } }))
    avisar(`${conta} conectada de novo`)
  },
  mudarTeto: (conta, teto) => set(({ contas }) => ({ contas: { ...contas, [conta]: { ...contas[conta], teto: Math.min(TETO_SEGURO, Math.max(0, teto)) } } })),

  conectarGoogle() {
    if (!useLoja.getState().demonstracao) return avisar('Ainda não disponível')
    set(({ google }) => ({ google: { ...google, conectado: true, sincronizadoEm: Date.now() } }))
    avisar('Google Agenda conectada')
  },
  desconectarGoogle() {
    set({ google: GOOGLE_DESLIGADO })
    avisar('Google Agenda desconectada')
  },
  ajustarGoogle: (mudanca) => set(({ google }) => ({ google: { ...google, ...mudanca } })),
  sincronizarGoogle: () => set(({ google }) => ({ google: { ...google, sincronizadoEm: Date.now() } })),
}))

export const useRoboAtivo = () => {
  const demonstracao = useLoja((s) => s.demonstracao)
  const conectado = useIntegracoes((s) => s.roboConectado)
  const ligado = useLoja((s) => s.roboLigado)
  return demonstracao && conectado && ligado
}
