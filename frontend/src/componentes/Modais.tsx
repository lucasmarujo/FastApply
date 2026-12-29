import { Component, lazy, Suspense, type ComponentType, type ReactNode, useState } from 'react'
import { useTela } from '@/estado/tela'
import { FolhaPendencias } from './mobile/FolhaPendencias'
import { Dialogo } from './ui/Dialogo'

type PropsModal = { id?: string }
type CarregarModal = () => Promise<{ default: ComponentType<PropsModal> }>
const carregarDetalhe: CarregarModal = () =>
  import('./DetalheCandidatura').then(({ DetalheCandidatura }) => ({ default: DetalheCandidatura as ComponentType<PropsModal> }))
const carregarFormulario: CarregarModal = () =>
  import('./FormularioNova').then(({ FormularioNova }) => ({ default: FormularioNova as ComponentType<PropsModal> }))

export class LimiteModal extends Component<{ children: ReactNode; tentar: () => void }, { falhou: boolean }> {
  state = { falhou: false }

  static getDerivedStateFromError() {
    return { falhou: true }
  }

  render() {
    if (this.state.falhou) {
      return (
        <div role="alert" className="space-y-3 p-6">
          <p id="titulo-modal">Não foi possível abrir este modal.</p>
          <button type="button" onClick={this.props.tentar}>
            Tentar de novo
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

/** No mobile, o detalhe tem o fundo das telas, e a nova candidatura ocupa boa parte da altura (M07 e M11). */
const PAINEL = { candidatura: 'max-lg:bg-superficie-fundo', nova: 'max-lg:min-h-[58dvh]', pendencias: undefined } as const

export function Modais() {
  const { modal, aberto, origem, fechar } = useTela()
  const [tentativa, setTentativa] = useState(0)
  const [carregadores, setCarregadores] = useState(() => ({ detalhe: lazy(carregarDetalhe), formulario: lazy(carregarFormulario) }))
  const DetalheCandidatura = carregadores.detalhe
  const FormularioNova = carregadores.formulario
  const tentar = () => {
    setCarregadores({ detalhe: lazy(carregarDetalhe), formulario: lazy(carregarFormulario) })
    setTentativa((valor) => valor + 1)
  }
  return (
    <Dialogo
      aberto={aberto && modal !== null}
      aoFechar={fechar}
      forma={modal?.tipo === 'candidatura' ? 'lateral' : 'central'}
      rotulo="titulo-modal"
      origem={origem}
      className={modal ? PAINEL[modal.tipo] : undefined}
    >
      <LimiteModal key={`${modal?.tipo ?? 'fechado'}-${tentativa}`} tentar={tentar}>
        <Suspense
          fallback={
            <p id="titulo-modal" role="status" className="p-6">
              Carregando…
            </p>
          }
        >
          {modal?.tipo === 'candidatura' && <DetalheCandidatura key={modal.id} id={modal.id} />}
          {modal?.tipo === 'nova' && <FormularioNova />}
          {modal?.tipo === 'pendencias' && <FolhaPendencias />}
        </Suspense>
      </LimiteModal>
    </Dialogo>
  )
}
