import { Component, lazy, type ReactNode, Suspense } from 'react'

type Props = {
  children: ReactNode
  aoTentar: () => void
  cabecalho?: ReactNode
}

class Limite extends Component<Props> {
  state = { falhou: false }

  static getDerivedStateFromError() {
    return { falhou: true }
  }

  render() {
    const { children, aoTentar, cabecalho } = this.props
    if (this.state.falhou) {
      return (
        <div className="p-6">
          {cabecalho}
          <p role="alert">Não foi possível carregar o conteúdo.</p>
          <button type="button" className="mt-3 underline" onClick={aoTentar}>
            Tentar novamente
          </button>
        </div>
      )
    }
    return (
      <Suspense
        fallback={
          <div className="p-6">
            {cabecalho}
            <p role="status">Carregando…</p>
          </div>
        }
      >
        {children}
      </Suspense>
    )
  }
}

export function sobDemanda<P extends object>(importar: () => Promise<{ default: React.ComponentType<P> }>) {
  const Inicial = lazy(importar)
  return class Conteudo extends Component<{ dados: P; cabecalho?: ReactNode }> {
    state = { Tela: Inicial, tentativa: 0 }

    tentar = () => {
      this.setState(({ tentativa }: { tentativa: number }) => ({ Tela: lazy(importar), tentativa: tentativa + 1 }))
    }

    render() {
      const { Tela, tentativa } = this.state
      return (
        <Limite key={tentativa} aoTentar={this.tentar} cabecalho={this.props.cabecalho}>
          <Tela {...this.props.dados} />
        </Limite>
      )
    }
  }
}
