import { create } from 'zustand'
import { type ContaDoRobo, type Contas, TETO_SEGURO } from '@/dominio/robo'
import { useLoja } from './loja'

export const LEMBRETES = ['10', '30', '60'] as const
export type Lembrete = (typeof LEMBRETES)[number]

type Google = { conectado: boolean; enviarEntrevistas: boolean; lerConvites: boolean; lembrete: Lembrete; sincronizadoEm: number | null }

type Integracoes = {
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
const ESTADO_INICIAL = { roboConectado: false, ultimoSinal: 0, contas: CONTAS_DESLIGADAS, google: GOOGLE_DESLIGADO }
const avisar = (texto: string) => useLoja.getState().avisar({ texto })

export const useIntegracoes = create<Integracoes>((set) => ({
  ...ESTADO_INICIAL,

  ativarDemonstracao: () => set({ roboConectado: true, ultimoSinal: Date.now(), contas: CONTAS_DEMO, google: GOOGLE_DESLIGADO }),
  reiniciar: () => set({ ...ESTADO_INICIAL, contas: CONTAS_DESLIGADAS, google: GOOGLE_DESLIGADO }),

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
