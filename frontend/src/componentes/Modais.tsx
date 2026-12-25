import { useTela } from '@/estado/tela'
import { sobDemanda } from './Carregamento'
import { Dialogo } from './ui/Dialogo'

const Detalhe = sobDemanda(async () => ({ default: (await import('./DetalheCandidatura')).DetalheCandidatura }))
const Nova = sobDemanda(async () => ({ default: (await import('./FormularioNova')).FormularioNova }))

export function Modais() {
  const modal = useTela((s) => s.modal)
  const aberto = useTela((s) => s.aberto)
  const origem = useTela((s) => s.origem)
  const fechar = useTela((s) => s.fechar)
  const cabecalho = (
    <div className="mb-4 flex justify-between">
      <h2 id="titulo-modal">{modal?.tipo === 'nova' ? 'Nova candidatura' : 'Detalhes da candidatura'}</h2>
      <button type="button" onClick={fechar}>
        Fechar
      </button>
    </div>
  )
  return (
    <Dialogo
      aberto={aberto && modal !== null}
      aoFechar={fechar}
      forma={modal?.tipo === 'candidatura' ? 'lateral' : 'central'}
      rotulo="titulo-modal"
      origem={origem}
    >
      {modal?.tipo === 'candidatura' && <Detalhe key={modal.id} dados={{ id: modal.id }} cabecalho={cabecalho} />}
      {modal?.tipo === 'nova' && <Nova dados={{}} cabecalho={cabecalho} />}
    </Dialogo>
  )
}
