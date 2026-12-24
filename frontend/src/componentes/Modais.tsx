import { lazy, Suspense } from 'react'
import { useTela } from '@/estado/tela'
import { Dialogo } from './ui/Dialogo'

const DetalheCandidatura = lazy(() => import('./DetalheCandidatura').then(({ DetalheCandidatura }) => ({ default: DetalheCandidatura })))
const FormularioNova = lazy(() => import('./FormularioNova').then(({ FormularioNova }) => ({ default: FormularioNova })))

export function Modais() {
  const modal = useTela((s) => s.modal)
  const aberto = useTela((s) => s.aberto)
  const origem = useTela((s) => s.origem)
  const fechar = useTela((s) => s.fechar)
  return (
    <Dialogo
      aberto={aberto && modal !== null}
      aoFechar={fechar}
      forma={modal?.tipo === 'candidatura' ? 'lateral' : 'central'}
      rotulo="titulo-modal"
      origem={origem}
    >
      <Suspense
        fallback={
          <p id="titulo-modal" role="status" className="p-6">
            Carregando…
          </p>
        }
      >
        {modal?.tipo === 'candidatura' && <DetalheCandidatura key={modal.id} id={modal.id} />}
        {modal?.tipo === 'nova' && <FormularioNova />}
      </Suspense>
    </Dialogo>
  )
}
