import { AnimatePresence, domMax, LazyMotion, MotionConfig } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useRef } from 'react'
import { sobDemanda } from './componentes/Carregamento'
import { Avisos } from './componentes/Avisos'
import { Barra } from './componentes/Barra'
import { Modais } from './componentes/Modais'
import { Topo } from './componentes/Topo'
import { useRobo } from './estado/robo'
import { useRota } from './estado/rota'
import { useSessao } from './estado/sessao'
import Entrar from './telas/Entrar'

const TELAS = {
  hoje: sobDemanda(() => import('./telas/Hoje')),
  candidaturas: sobDemanda(() => import('./telas/Candidaturas')),
  fila: sobDemanda(() => import('./telas/Fila')),
  agenda: sobDemanda(() => import('./telas/Agenda')),
  analises: sobDemanda(() => import('./telas/Analises')),
  mentor: sobDemanda(() => import('./telas/Mentor')),
  integracoes: sobDemanda(() => import('./telas/Integracoes')),
  perfil: sobDemanda(() => import('./telas/Perfil')),
}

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
  const Tela = TELAS[rota]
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
                  <Tela dados={{}} />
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
