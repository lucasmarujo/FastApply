import { Component, type ComponentType, lazy, type ReactNode, Suspense, useState } from 'react'
import { Painel } from './ui/Bloco'
import { Botao } from './ui/Botao'
import { Esqueleto } from './ui/Esqueleto'

type Modulo = { default: ComponentType }
type Carregar = () => Promise<Modulo>

class FalhaImportacao extends Error {
  constructor(
    readonly desatualizada = false,
    readonly repetida = false,
  ) {
    super('Não foi possível carregar a tela')
  }
}

async function versaoMudou() {
  const entrada = document.querySelector<HTMLScriptElement>('script[type="module"][src]')
  if (!entrada) return false
  try {
    const resposta = await fetch(location.pathname, { cache: 'no-store', signal: AbortSignal.timeout(3000) })
    if (!resposta.ok) return false
    const pagina = new DOMParser().parseFromString(await resposta.text(), 'text/html')
    const atual = pagina.querySelector('script[type="module"][src]')?.getAttribute('src')
    return Boolean(atual && new URL(atual, location.href).href !== entrada.src)
  } catch {
    return false
  }
}

async function importar(carregar: Carregar, repetida = false): Promise<Modulo> {
  if (repetida && (await versaoMudou())) throw new FalhaImportacao(true)
  try {
    return await carregar()
  } catch {
    throw new FalhaImportacao(false, repetida)
  }
}

type PropsLimite = { children: ReactNode; tentar: (erro?: FalhaImportacao) => void }

class LimiteTela extends Component<PropsLimite, { falhou: boolean; importacao?: FalhaImportacao }> {
  state: { falhou: boolean; importacao?: FalhaImportacao } = { falhou: false }

  static getDerivedStateFromError(erro: unknown) {
    return { falhou: true, importacao: erro instanceof FalhaImportacao ? erro : undefined }
  }

  render() {
    if (!this.state.falhou) return this.props.children
    const falha = this.state.importacao
    return (
      <Painel className="m-4 space-y-4 lg:m-6">
        <p role="alert" className="text-texto-principal texto-corpo">
          {falha?.desatualizada ? 'Uma nova versão do portal está disponível. Recarregue a página para continuar.' : 'Não foi possível abrir esta tela.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {!falha?.desatualizada && <Botao onClick={() => this.props.tentar(falha)}>Tentar de novo</Botao>}
          {(falha?.desatualizada || falha?.repetida) && (
            <Botao tipo={falha.desatualizada ? 'primario' : 'escuro'} onClick={() => location.reload()}>
              Recarregar página
            </Botao>
          )}
        </div>
      </Painel>
    )
  }
}

export function TelaSobDemanda({ carregar, repetir }: { carregar: Carregar; repetir: Carregar }) {
  const [{ Tela, chave }, definirTela] = useState(() => ({ Tela: lazy(() => importar(carregar)), chave: 0 }))

  return (
    <LimiteTela
      key={chave}
      tentar={(erro) => definirTela(({ chave }) => ({ Tela: lazy(() => (erro ? importar(repetir, true) : importar(carregar))), chave: chave + 1 }))}
    >
      <Suspense
        fallback={
          <div role="status" className="space-y-4 p-4 lg:p-6">
            <span className="sr-only">Carregando tela…</span>
            <Esqueleto className="h-8 max-w-full" />
            <Esqueleto className="h-36 w-full rounded-cartao" />
            <Esqueleto className="h-36 w-full rounded-cartao" />
          </div>
        }
      >
        <Tela />
      </Suspense>
    </LimiteTela>
  )
}
