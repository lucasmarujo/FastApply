import { AnimatePresence, domMax, LazyMotion, MotionConfig } from 'motion/react'
import * as m from 'motion/react-m'
import { type ComponentType, useEffect, useRef } from 'react'
import { Avisos } from './componentes/Avisos'
import { Barra } from './componentes/Barra'
import { Modais } from './componentes/Modais'
import { TelaSobDemanda } from './componentes/TelaSobDemanda'
import { Topo } from './componentes/Topo'
import { useRobo } from './estado/robo'
import { type Rota, useRota } from './estado/rota'
import { useSessao } from './estado/sessao'
import Entrar from './telas/Entrar'

const TELAS = {
  hoje: './telas/Hoje.tsx',
  candidaturas: './telas/Candidaturas.tsx',
  fila: './telas/Fila.tsx',
  agenda: './telas/Agenda.tsx',
  analises: './telas/Analises.tsx',
  mentor: './telas/Mentor.tsx',
  integracoes: './telas/Integracoes.tsx',
  perfil: './telas/Perfil.tsx',
} as const satisfies Record<Rota, string>

type ModuloTela = { default: ComponentType }
const carregarTelas = import.meta.glob<ModuloTela>('./telas/{Hoje,Candidaturas,Fila,Agenda,Analises,Mentor,Integracoes,Perfil}.tsx')
// O Vite emite uma entrada distinta para a retentativa, sem depender da mensagem do navegador.
const repetirTelas = import.meta.glob<ModuloTela>('./telas/{Hoje,Candidaturas,Fila,Agenda,Analises,Mentor,Integracoes,Perfil}.tsx', {
  query: '?retentativa',
})

export function App() {
  const dentro = useSessao((s) => s.situacao === 'dentro')
  useEffect(() => {
    void useSessao.getState().carregar()
  }, [])
  return dentro ? <Portal /> : <Entrar />
}

function Portal() {
  const rota = useRota()
  const rolagem = useRef<HTMLElement>(null)
  useRobo()
  useEffect(() => {
    rolagem.current?.scrollTo(0, 0)
  }, [rota])

  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
        <div className="flex h-full bg-superficie-lateral">
          <Barra rota={rota} />
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-superficie-fundo lg:my-2.5 lg:mr-2.5 lg:rounded-cartao">
            <Topo rota={rota} />
            <main ref={rolagem} className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto max-lg:mb-[108px]">
              <AnimatePresence mode="wait" initial={false}>
                <m.div
                  key={rota}
                  className="h-full"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8, transition: { duration: 0.12 } }}
                >
                  <TelaSobDemanda carregar={carregarTelas[TELAS[rota]]} repetir={repetirTelas[TELAS[rota]]} />
                </m.div>
              </AnimatePresence>
            </main>
          </div>
        </div>
        <Modais />
        <Avisos />
      </MotionConfig>
    </LazyMotion>
  )
}
