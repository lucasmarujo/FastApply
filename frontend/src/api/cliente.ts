import { enderecoDaApi } from '@/config'

export type ProblemField = { campo: string; mensagem: string }

/** RFC 9457 problem document returned by the API. */
export type Problem = {
  type?: string
  title?: string
  status?: number
  detail?: string
  codigo?: string
  campos?: ProblemField[]
}

export const API_TIMEOUT_MS = 10_000

export class ApiError extends Error {
  readonly status: number
  readonly problem: Problem | null
  readonly codigo: string | null
  readonly campos: ProblemField[]
  readonly retryAfterSeconds: number | null
  readonly rateLimitRemaining: number | null

  constructor(
    message: string,
    options: {
      status: number
      problem?: Problem | null
      codigo?: string | null
      retryAfterSeconds?: number | null
      rateLimitRemaining?: number | null
      cause?: unknown
    },
  ) {
    super(message, { cause: options.cause })
    this.name = 'ApiError'
    this.status = options.status
    this.problem = options.problem ?? null
    this.codigo = options.codigo ?? options.problem?.codigo ?? null
    this.campos = options.problem?.campos ?? []
    this.retryAfterSeconds = options.retryAfterSeconds ?? null
    this.rateLimitRemaining = options.rateLimitRemaining ?? null
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError

/** The warning shown when the API throttles a request. */
export function rateLimitMessage(error: ApiError): string {
  if (error.retryAfterSeconds !== null) return `Muitos pedidos seguidos. Tente de novo em ${error.retryAfterSeconds} s.`
  return 'Muitos pedidos seguidos. Tente de novo em instantes.'
}

export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return rateLimitMessage(error)
    if (error.status === 0) return 'Não deu para falar com o servidor. Tente de novo em instantes.'
    return error.problem?.detail || error.message || 'Algo deu errado. Tente de novo em instantes.'
  }
  return 'Algo deu errado. Tente de novo em instantes.'
}

let unauthorizedHandler: (() => void) | null = null
let lastRateLimitRemaining: number | null = null

/** Registers the session callback invoked whenever any request answers 401. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

export function getRateLimitRemaining(): number | null {
  return lastRateLimitRemaining
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${enderecoDaApi()}${normalized}`
}

function readIntegerHeader(response: Response, name: string): number | null {
  const raw = response.headers.get(name)
  if (raw === null) return null
  const value = Number.parseInt(raw, 10)
  return Number.isFinite(value) && value >= 0 ? value : null
}

async function readProblem(response: Response): Promise<Problem | null> {
  try {
    const text = await response.text()
    if (text === '') return null
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null) return null
    const problem = parsed as Record<string, unknown>
    const campos = Array.isArray(problem.campos)
      ? problem.campos.filter(
          (campo): campo is ProblemField =>
            typeof campo === 'object' &&
            campo !== null &&
            typeof (campo as Record<string, unknown>).campo === 'string' &&
            typeof (campo as Record<string, unknown>).mensagem === 'string',
        )
      : undefined
    return {
      type: typeof problem.type === 'string' ? problem.type : undefined,
      title: typeof problem.title === 'string' ? problem.title : undefined,
      status: typeof problem.status === 'number' ? problem.status : undefined,
      detail: typeof problem.detail === 'string' ? problem.detail : undefined,
      codigo: typeof problem.codigo === 'string' ? problem.codigo : undefined,
      campos,
    }
  } catch {
    return null
  }
}

type RequestBody = BodyInit | Record<string, unknown> | unknown[] | null | undefined

export type RequestOptions = Omit<RequestInit, 'body'> & {
  body?: RequestBody
  timeoutMs?: number
}

function isBodyInit(body: unknown): body is BodyInit {
  return (
    typeof body === 'string' ||
    body instanceof Blob ||
    body instanceof FormData ||
    body instanceof URLSearchParams ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream)
  )
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers: rawHeaders, timeoutMs = API_TIMEOUT_MS, signal, ...init } = options
  const headers = new Headers(rawHeaders)
  let payload: BodyInit | undefined
  if (body !== undefined && body !== null) {
    if (isBodyInit(body)) payload = body
    else {
      payload = JSON.stringify(body)
      if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    }
  }

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const repassarAborto = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', repassarAborto, { once: true })
  }

  try {
    let response: Response
    try {
      response = await fetch(apiUrl(path), {
        ...init,
        body: payload,
        headers,
        credentials: init.credentials ?? 'same-origin',
        signal: controller.signal,
      })
    } catch (error) {
      throw new ApiError(timedOut ? 'O servidor demorou para responder.' : 'Não deu para falar com o servidor.', {
        status: 0,
        codigo: timedOut ? 'tempo_esgotado' : 'falha_de_rede',
        cause: error,
      })
    }

    const rateLimitRemaining = readIntegerHeader(response, 'RateLimit-Remaining')
    lastRateLimitRemaining = rateLimitRemaining

    if (response.status === 401 && !controller.signal.aborted) {
      try {
        unauthorizedHandler?.()
      } catch {
        // A session callback failure must not hide the API response.
      }
    }

    if (!response.ok) {
      const problem = await readProblem(response)
      const retryAfterSeconds = readIntegerHeader(response, 'Retry-After')
      const fallback = problem?.detail || `O servidor respondeu ${response.status}.`
      const message = response.status === 429 && retryAfterSeconds !== null ? `Muitos pedidos seguidos. Tente de novo em ${retryAfterSeconds} s.` : fallback
      throw new ApiError(message, {
        status: response.status,
        problem,
        retryAfterSeconds,
        rateLimitRemaining,
      })
    }

    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', repassarAborto)
  }
}
