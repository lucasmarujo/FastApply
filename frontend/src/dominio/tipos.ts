import type { components } from '@/api/contrato'

export const ETAPAS = ['enviada', 'triagem', 'tecnica', 'final', 'oferta', 'recusada'] as const satisfies readonly Etapa[]
export type Etapa = components['schemas']['Etapa']

export const ETAPAS_FUNIL = ['enviada', 'triagem', 'tecnica', 'final', 'oferta'] as const satisfies readonly Etapa[]

export const NOME_ETAPA: Record<Etapa, string> = {
  enviada: 'Enviada',
  triagem: 'Triagem',
  tecnica: 'Técnica',
  final: 'Final',
  oferta: 'Oferta',
  recusada: 'Recusada',
}

export const PLATAFORMAS = ['LinkedIn', 'Gupy', 'Ashby', 'Greenhouse', 'Lever'] as const satisfies readonly Plataforma[]
export type Plataforma = components['schemas']['Plataforma']

export type Candidatura = components['schemas']['Candidatura']
export type Passo = Candidatura['historico'][number]

export type Entrevista = {
  id: string
  candidaturaId: string
  titulo: string
  inicio: number
  minutos: number
}

export type Vaga = {
  id: string
  empresa: string
  cargo: string
  plataforma: Plataforma
  aderencia: number
  salario: string | null
  motivo: string
  palavras: string[]
}

export type Pendencia = {
  id: string
  empresa: string
  cargo: string
  plataforma: Plataforma
  aderencia: number
  respostas: number
}

export type Perfil = { nome: string; cargo: string; tex: string }
