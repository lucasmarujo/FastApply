import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiErrorMessage, apiUrl, request, setUnauthorizedHandler } from '@/api/cliente'
import { demonstracaoAtiva, lerConfiguracao, normalizarEnderecoDaApi, validarDemonstracaoNoBuild } from '@/config'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  setUnauthorizedHandler(null)
})

describe('configuração do portal', () => {
  it('aceita endereço vazio ou caminho relativo sem barra no fim', () => {
    expect(normalizarEnderecoDaApi(undefined)).toBe('')
    expect(normalizarEnderecoDaApi('')).toBe('')
    expect(normalizarEnderecoDaApi('/api')).toBe('/api')
  })

  it.each(['https://api.exemplo.com', '//host', '/api/', '/api?x=1', '/api#x', '/api\\x', '/api x'])('recusa endereço inválido %s', (endereco) => {
    expect(() => normalizarEnderecoDaApi(endereco)).toThrow(/VITE_API_ENDERECO/)
  })

  it('só liga a demonstração com o valor exato true', () => {
    expect(demonstracaoAtiva({ VITE_DEMONSTRACAO: 'true' })).toBe(true)
    expect(demonstracaoAtiva({ VITE_DEMONSTRACAO: 'false' })).toBe(false)
    expect(demonstracaoAtiva({ VITE_DEMONSTRACAO: '1' })).toBe(false)
    expect(demonstracaoAtiva({})).toBe(false)
  })

  it('lê endereço e demonstração juntos', () => {
    expect(lerConfiguracao({ VITE_DEMONSTRACAO: 'true', VITE_API_ENDERECO: '/api' })).toEqual({ demonstracao: true, enderecoDaApi: '/api' })
  })

  it('aplica o endereço relativo da API nas URLs do cliente', () => {
    vi.stubEnv('VITE_API_ENDERECO', '/api')
    expect(apiUrl('/v1/account')).toBe('/api/v1/account')
    expect(apiUrl('/v1/auth/discord')).toBe('/api/v1/auth/discord')
  })
})

describe('guarda de build da demonstração', () => {
  it.each(['preview', 'development'])('permite build de demonstração em %s', (vercelEnv) => {
    expect(() => validarDemonstracaoNoBuild('build', { VITE_DEMONSTRACAO: 'true', VERCEL_ENV: vercelEnv })).not.toThrow()
  })

  it('recusa produção com demonstração', () => {
    expect(() => validarDemonstracaoNoBuild('build', { VITE_DEMONSTRACAO: 'true', VERCEL_ENV: 'production' })).toThrow()
  })

  it('recusa build de demonstração sem VERCEL_ENV', () => {
    expect(() => validarDemonstracaoNoBuild('build', { VITE_DEMONSTRACAO: 'true' })).toThrow()
  })

  it('permite build sem demonstração', () => {
    expect(() => validarDemonstracaoNoBuild('build', { VITE_DEMONSTRACAO: 'false' })).not.toThrow()
  })
})

describe('cliente da API', () => {
  it('traduz 429 com Retry-After sem repetir o pedido', async () => {
    const buscar = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ codigo: 'limite', detail: 'Muitos pedidos' }), {
          status: 429,
          headers: { 'Retry-After': '7', 'RateLimit-Remaining': '0' },
        }),
      )
    vi.stubGlobal('fetch', buscar)
    let erro: unknown
    try {
      await request('/v1/applications')
    } catch (e) {
      erro = e
    }
    expect(erro).toBeInstanceOf(ApiError)
    expect(erro).toMatchObject({ status: 429, retryAfterSeconds: 7, rateLimitRemaining: 0 })
    expect(apiErrorMessage(erro)).toBe('Muitos pedidos seguidos. Tente de novo em 7 s.')
    expect(buscar).toHaveBeenCalledTimes(1)
  })

  it('lê erro RFC 9457 e chama o tratamento de 401', async () => {
    const tratar = vi.fn()
    setUnauthorizedHandler(tratar)
    const buscar = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ codigo: 'sessao_invalida', detail: 'Entre de novo', campos: [{ campo: 'x', mensagem: 'ruim' }] }), { status: 401 }),
      )
    vi.stubGlobal('fetch', buscar)
    await expect(request('/v1/account')).rejects.toMatchObject({ status: 401, codigo: 'sessao_invalida', campos: [{ campo: 'x', mensagem: 'ruim' }] })
    expect(tratar).toHaveBeenCalledOnce()
  })
})
