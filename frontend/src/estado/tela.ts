import { create } from 'zustand'
import type { Etapa } from '@/dominio/tipos'
import { irPara } from './rota'

type Modal = { tipo: 'candidatura'; id: string } | { tipo: 'nova' } | { tipo: 'pendencias' }

type Tela = {
  modal: Modal | null
  aberto: boolean
  origem: HTMLElement | null
  etapa: Etapa | 'todas'
  irParaPendencias: boolean
  abrir(modal: Modal, origem?: HTMLElement | null): void
  fechar(): void
  filtrarEtapa(etapa: Etapa | 'todas'): void
  verEtapa(etapa: Etapa): void
  reiniciar(): void
  verPendencias(): void
}

export const useTela = create<Tela>((set) => ({
  modal: null,
  aberto: false,
  origem: null,
  etapa: 'todas',
  irParaPendencias: false,
  abrir: (modal, origem = null) => set({ modal, origem, aberto: true }),
  fechar: () => set({ aberto: false }),
  filtrarEtapa: (etapa) => set({ etapa }),
  verEtapa(etapa) {
    set({ etapa })
    irPara('candidaturas')
  },
  reiniciar: () => set({ modal: null, aberto: false, origem: null, etapa: 'todas' }),
  verPendencias() {
    set({ irParaPendencias: true })
    irPara('fila')
  },
}))
