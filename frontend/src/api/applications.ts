import type { Etapa, Plataforma } from '@/dominio/tipos'
import { request } from './cliente'

export type Application = {
  id: string
  empresa: string
  cargo: string
  plataforma: Plataforma
  etapa: Etapa
  aderencia: number | null
  salario: string | null
  palavras: string[]
  historico: { etapa: Etapa; em: number }[]
  enviadaEm: number
  atualizadaEm: number
  peloRobo: boolean
  arquivada: boolean
  notas: string
}

export type NewApplication = {
  empresa: string
  cargo: string
  plataforma: Plataforma
}

export type ApplicationFilters = {
  busca?: string
  etapa?: Etapa
  plataforma?: Plataforma
  incluirArquivadas?: boolean
  pagina?: number
  limite?: number
}

export type Page<T> = {
  dados: T[]
  pagina: number
  limite: number
  quantidade: number
  total: number
  totalPaginas: number
}

type RequestOptions = { signal?: AbortSignal }

type CreateOptions = RequestOptions & { idempotencyKey?: string }

function queryString(filters: ApplicationFilters): string {
  const params = new URLSearchParams()
  if (filters.busca !== undefined) params.set('busca', filters.busca)
  if (filters.etapa !== undefined) params.set('etapa', filters.etapa)
  if (filters.plataforma !== undefined) params.set('plataforma', filters.plataforma)
  if (filters.incluirArquivadas !== undefined) params.set('incluirArquivadas', String(filters.incluirArquivadas))
  if (filters.pagina !== undefined) params.set('pagina', String(filters.pagina))
  if (filters.limite !== undefined) params.set('limite', String(filters.limite))
  const query = params.toString()
  return query === '' ? '' : `?${query}`
}

function id(applicationId: string): string {
  return encodeURIComponent(applicationId)
}

export function listApplications(filters: ApplicationFilters = {}, options: RequestOptions = {}): Promise<Page<Application>> {
  return request<Page<Application>>(`/v1/applications${queryString(filters)}`, { method: 'GET', signal: options.signal })
}

export function getApplication(applicationId: string, options: RequestOptions = {}): Promise<Application> {
  return request<Application>(`/v1/applications/${id(applicationId)}`, { method: 'GET', signal: options.signal })
}

function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `application-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function createApplication(
  input: NewApplication,
  options: string | CreateOptions = {},
): Promise<Application> {
  const resolved = typeof options === 'string' ? { idempotencyKey: options } : options
  const key = resolved.idempotencyKey ?? newIdempotencyKey()
  return request<Application>('/v1/applications', {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: { empresa: input.empresa, cargo: input.cargo, plataforma: input.plataforma },
    signal: resolved.signal,
  })
}

export function changeApplicationStage(applicationId: string, etapa: Etapa, atualizadaEm: number, options: RequestOptions = {}): Promise<Application> {
  return request<Application>(`/v1/applications/${id(applicationId)}/stage`, {
    method: 'PATCH',
    body: { etapa, atualizadaEm },
    signal: options.signal,
  })
}

export function undoApplicationStage(applicationId: string, em: number, options: RequestOptions = {}): Promise<Application> {
  return request<Application>(`/v1/applications/${id(applicationId)}/stages/${em}`, {
    method: 'DELETE',
    signal: options.signal,
  })
}

export function updateApplicationNotes(applicationId: string, notas: string, atualizadaEm: number, options: RequestOptions = {}): Promise<Application> {
  return request<Application>(`/v1/applications/${id(applicationId)}/notes`, {
    method: 'PATCH',
    body: { notas, atualizadaEm },
    signal: options.signal,
  })
}

export function archiveApplication(applicationId: string, arquivada: boolean, options: RequestOptions = {}): Promise<Application> {
  return request<Application>(`/v1/applications/${id(applicationId)}/archive`, {
    method: 'PATCH',
    body: { arquivada },
    signal: options.signal,
  })
}
