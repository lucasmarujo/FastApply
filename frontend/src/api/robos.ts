import { request } from './cliente'

export type Robo = { id: string; nome: string; versao: string; online: boolean }
export type CodigoDoRobo = { codigo: string; expira_em: string }

export const listarRobos = (signal: AbortSignal) => request<Robo[]>('/v1/robot-devices', { method: 'GET', signal })
export const gerarCodigoDoRobo = (signal: AbortSignal) => request<CodigoDoRobo>('/v1/robot-devices/pairing-codes', { method: 'POST', signal })
export const desconectarRobo = (id: string, signal: AbortSignal) => request<void>(`/v1/robot-devices/${encodeURIComponent(id)}`, { method: 'DELETE', signal })
