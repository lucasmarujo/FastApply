export type VariaveisDoPortal = {
  VITE_DEMONSTRACAO?: string
  VITE_API_ENDERECO?: string
  VERCEL_ENV?: string
}

export const TEXTO_INDISPONIVEL = 'Ainda não disponível'

const MENSAGEM_ENDERECO_INVALIDO =
  'VITE_API_ENDERECO deve ser um caminho relativo começando com uma barra, sem barra no fim, como /api. Endereços absolutos e //host não são aceitos.'

/**
 * Valida o endereço da API configurado por VITE_API_ENDERECO.
 *
 * O portal só fala com a API na mesma origem, opcionalmente debaixo de um
 * caminho relativo como `/api`. URL absoluta, `//host`, barra no fim, espaços,
 * query ou fragmento são recusados para o cookie de sessão e o proxy continuarem
 * funcionando.
 */
export function normalizarEnderecoDaApi(valor: string | undefined): string {
  const endereco = valor ?? ''
  if (endereco === '') return ''
  const invalido =
    !endereco.startsWith('/') ||
    endereco.startsWith('//') ||
    endereco.endsWith('/') ||
    /\s/.test(endereco) ||
    endereco.includes('?') ||
    endereco.includes('#') ||
    endereco.includes('\\')
  if (invalido) throw new Error(MENSAGEM_ENDERECO_INVALIDO)
  return endereco
}

export function validarEnderecoDaApi(valor: string | undefined): void {
  normalizarEnderecoDaApi(valor)
}

/**
 * Guarda de build: dados de exemplo só podem existir em preview ou desenvolvimento.
 * Produção (ou um build sem VERCEL_ENV) com VITE_DEMONSTRACAO=true falha.
 */
export function validarDemonstracaoNoBuild(command: string, env: VariaveisDoPortal): void {
  validarEnderecoDaApi(env.VITE_API_ENDERECO)
  if (command !== 'build' || env.VITE_DEMONSTRACAO !== 'true') return
  if (env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'development') return
  throw new Error(
    'VITE_DEMONSTRACAO=true só pode ser usado em build de preview ou desenvolvimento (VERCEL_ENV=preview ou development). Nunca gere produção com dados de exemplo.',
  )
}

export function demonstracaoAtiva(env: VariaveisDoPortal = import.meta.env): boolean {
  return env.VITE_DEMONSTRACAO === 'true'
}

export function lerConfiguracao(env: VariaveisDoPortal = import.meta.env): { demonstracao: boolean; enderecoDaApi: string } {
  return {
    demonstracao: demonstracaoAtiva(env),
    enderecoDaApi: normalizarEnderecoDaApi(env.VITE_API_ENDERECO),
  }
}

/** Lido a cada chamada para os testes conseguirem trocar o ambiente; no build o Vite substitui o valor. */
export function enderecoDaApi(): string {
  return lerConfiguracao().enderecoDaApi
}
