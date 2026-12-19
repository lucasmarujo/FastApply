import { AnimatePresence, domMax, LazyMotion, MotionConfig } from 'motion/react'
import * as m from 'motion/react-m'
import { lazy, Suspense, useEffect, useRef } from 'react'
import { Avisos } from './componentes/Avisos'
import { Barra } from './componentes/Barra'
import { Modais } from './componentes/Modais'
import { BuscaCheia } from './componentes/mobile/BuscaCheia'
import { Topo } from './componentes/Topo'
import { useBuscaAberta } from './estado/busca'
import { useDesktop } from './estado/largura'
import { useRobo } from './estado/robo'
import { type Rota, type RotaDesktop, useRota } from './estado/rota'
import { useSessao } from './estado/sessao'
import Entrar from './telas/Entrar'
import { Carregando } from './telas/mobile/Carregando'
import EntrarMobile from './telas/mobile/Entrar'

const TELAS: Record<RotaDesktop, ReturnType<typeof lazy>> = {
  hoje: lazy(() => import('./telas/Hoje')),
  candidaturas: lazy(() => import('./telas/Candidaturas')),
  fila: lazy(() => import('./telas/Fila')),
  agenda: lazy(() => import('./telas/Agenda')),
  analises: lazy(() => import('./telas/Analises')),
  mentor: lazy(() => import('./telas/Mentor')),
  integracoes: lazy(() => import('./telas/Integracoes')),
  perfil: lazy(() => import('./telas/Perfil')),
}

/** O mobile tem telas próprias, desenhadas em M01 a M16. Não são o desktop encolhido. */
const TELAS_MOBILE: Record<Rota, ReturnType<typeof lazy>> = {
  hoje: lazy(() => import('./telas/mobile/Hoje')),
  candidaturas: lazy(() => import('./telas/mobile/Candidaturas')),
  fila: lazy(() => import('./telas/mobile/Fila')),
  agenda: lazy(() => import('./telas/mobile/Agenda')),
  analises: lazy(() => import('./telas/mobile/Analises')),
  mentor: lazy(() => import('./telas/mobile/Mentor')),
  integracoes: lazy(() => import('./telas/mobile/Integracoes')),
  perfil: lazy(() => import('./telas/mobile/Perfil')),
  dados: lazy(() => import('./telas/mobile/Dados')),
}

/** O motion vale também para a barra de abas do carregamento. */
export function App() {
  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
        <Conteudo />
      </MotionConfig>
    </LazyMotion>
  )
}

function Conteudo() {
  const situacao = useSessao((s) => s.situacao)
  const desktop = useDesktop()
  const rota = useRota()
  useEffect(() => {
    void useSessao.getState().carregar()
  }, [])
  if (situacao === 'dentro') return <Portal />
  if (desktop) return <Entrar />
  if (situacao !== 'carregando') return <EntrarMobile />
  return (
    <>
      <Barra rota={rota} />
      <Carregando rota={rota} />
    </>
  )
}

function Portal() {
  const rota = useRota()
  const rolagem = useRef<HTMLElement>(null)
  const desktop = useDesktop()
  const buscando = useBuscaAberta() && !desktop
  const rotaDesktop = rota === 'dados' ? 'perfil' : rota
  const Tela = desktop ? TELAS[rotaDesktop] : TELAS_MOBILE[rota]
  useRobo()
  useEffect(() => {
    rolagem.current?.scrollTo(0, 0)
  }, [rota])

  return (
    <>
      <div inert={buscando} className="flex h-full bg-superficie-lateral">
        <Barra rota={desktop ? rotaDesktop : rota} />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-superficie-fundo max-lg:pr-[env(safe-area-inset-right)] max-lg:pl-[env(safe-area-inset-left)] lg:my-2.5 lg:mr-2.5 lg:rounded-cartao">
          {desktop && <Topo rota={rotaDesktop} />}
          <main ref={rolagem} className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
            <AnimatePresence mode="wait" initial={false}>
              <m.div
                key={desktop ? rotaDesktop : `mobile-${rota}`}
                className="h-full"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8, transition: { duration: 0.12 } }}
              >
                <Suspense fallback={desktop ? null : <Carregando rota={rota} />}>
                  <Tela />
                </Suspense>
              </m.div>
            </AnimatePresence>
          </main>
        </div>
      </div>
      {!desktop && <BuscaCheia />}
      <Modais />
      <Avisos />
    </>
  )
}
