import { create } from 'zustand'
import { ApiError, apiUrl, request, setUnauthorizedHandler } from '@/api/cliente'
import { useIntegracoes } from './integracoes'
import { useLoja } from './loja'
import { useTela } from './tela'

export type Conta = { id: string; usuario: string; nome: string; foto_url: string | null; criada_em: string }

export const enderecoDeEntrada = () => apiUrl('/v1/auth/discord')
export const ENDERECO_DE_ENTRADA = apiUrl('/v1/auth/discord')

type Sessao = {
  situacao: 'carregando' | 'dentro' | 'fora' | 'erro'
  conta: Conta | null
  carregar(): Promise<void>
  revalidar(): Promise<void>
  sair(): Promise<void>
}

let geracao = 0

function limparPortal() {
  useLoja.getState().limpar()
  useTela.getState().reiniciar()
  useIntegracoes.getState().reiniciar()
}

function encerrarLocal(set: (estado: Partial<Sessao>) => void) {
  geracao++
  limparPortal()
  set({ situacao: 'fora', conta: null })
}

export const useSessao = create<Sessao>((set, get) => ({
  situacao: 'carregando',
  conta: null,

  async carregar() {
    const minha = ++geracao
    set({ situacao: 'carregando' })
    try {
      const conta = await request<Conta>('/v1/account', { method: 'GET' })
      if (minha !== geracao) return
      const anterior = get().conta?.id ?? null
      if (anterior !== conta.id || useLoja.getState().contaId !== conta.id || useLoja.getState().demonstracao) {
        limparPortal()
        useLoja.getState().definirConta(conta.id)
      }
      set({ situacao: 'dentro', conta })
    } catch (erro) {
      if (minha !== geracao) return
      if (erro instanceof ApiError && erro.status === 401) {
        encerrarLocal(set)
        return
      }
      set({ situacao: 'erro' })
    }
  },

  async revalidar() {
    if (get().situacao !== 'dentro' || useLoja.getState().demonstracao) return
    const minha = ++geracao
    try {
      const conta = await request<Conta>('/v1/account', { method: 'GET' })
      if (minha !== geracao) return
      if (useLoja.getState().demonstracao) return
      const anterior = get().conta?.id ?? null
      if (anterior !== conta.id || useLoja.getState().contaId !== conta.id) {
        limparPortal()
        useLoja.getState().definirConta(conta.id)
      }
      set({ situacao: 'dentro', conta })
    } catch (erro) {
      if (minha !== geracao) return
      if (erro instanceof ApiError && erro.status === 401) encerrarLocal(set)
    }
  },

  async sair() {
    if (useLoja.getState().demonstracao) return
    const minha = ++geracao
    try {
      await request<void>('/v1/auth/logout', { method: 'POST' })
      if (minha !== geracao) return
      geracao++
      limparPortal()
      set({ situacao: 'fora', conta: null })
    } catch (erro) {
      if (erro instanceof ApiError && erro.status === 401) {
        encerrarLocal(set)
        return
      }
      if (minha !== geracao) return
      useLoja.getState().avisar({ texto: 'Não deu para sair. Tente de novo' })
    }
  },
}))

setUnauthorizedHandler(() => {
  geracao++
  limparPortal()
  useSessao.setState({ situacao: 'fora', conta: null })
})
