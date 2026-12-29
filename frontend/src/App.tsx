import { AnimatePresence, domAnimation, LazyMotion, MotionConfig } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useRef, useState } from 'react'
import type { ComponentType } from 'react'
import { Avisos } from './componentes/Avisos'
import { Barra } from './componentes/Barra'
import { Carregamento } from './componentes/Carregamento'
import { Modais } from './componentes/Modais'
import { TelaSobDemanda } from './componentes/TelaSobDemanda'
import { BuscaCheia } from './componentes/mobile/BuscaCheia'
import { Topo } from './componentes/Topo'
import { useLoja } from './estado/loja'
import { useBuscaAberta } from './estado/busca'
import { useDesktop } from './estado/largura'
import { useRobo } from './estado/robo'
import { type Rota, type RotaDesktop, useRota } from './estado/rota'
import { useSessao } from './estado/sessao'
import Entrar from './telas/Entrar'
import { Carregando } from './telas/mobile/Carregando'
import EntrarMobile from './telas/mobile/Entrar'

const recursosMotion = () => import('./recursosMotion').then(({ default: recursos }) => recursos).catch(() => domAnimation)

const TELAS: Record<RotaDesktop, string> = {
  hoje: './telas/Hoje.tsx',
  candidaturas: './telas/Candidaturas.tsx',
  fila: './telas/Fila.tsx',
  agenda: './telas/Agenda.tsx',
  analises: './telas/Analises.tsx',
  mentor: './telas/Mentor.tsx',
  integracoes: './telas/Integracoes.tsx',
  perfil: './telas/Perfil.tsx',
}

/** O mobile tem telas próprias, desenhadas em M01 a M16. Não são o desktop encolhido. */
const TELAS_MOBILE: Record<Rota, string> = {
  hoje: './telas/mobile/Hoje.tsx',
  candidaturas: './telas/mobile/Candidaturas.tsx',
  fila: './telas/mobile/Fila.tsx',
  agenda: './telas/mobile/Agenda.tsx',
  analises: './telas/mobile/Analises.tsx',
  mentor: './telas/mobile/Mentor.tsx',
  integracoes: './telas/mobile/Integracoes.tsx',
  perfil: './telas/mobile/Perfil.tsx',
  dados: './telas/mobile/Dados.tsx',
}

type ModuloTela = { default: ComponentType }
const carregarTelas = import.meta.glob<ModuloTela>([
  './telas/{Hoje,Candidaturas,Fila,Agenda,Analises,Mentor,Integracoes,Perfil}.tsx',
  './telas/mobile/{Hoje,Candidaturas,Fila,Agenda,Analises,Mentor,Integracoes,Perfil,Dados}.tsx',
])
const repetirTelas = import.meta.glob<ModuloTela>(
  [
    './telas/{Hoje,Candidaturas,Fila,Agenda,Analises,Mentor,Integracoes,Perfil}.tsx',
    './telas/mobile/{Hoje,Candidaturas,Fila,Agenda,Analises,Mentor,Integracoes,Perfil,Dados}.tsx',
  ],
  { query: '?retentativa' },
)

/** O motion vale também para a barra de abas do carregamento. */
export function App() {
  return (
    <LazyMotion features={recursosMotion} strict>
      <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
        <Conteudo />
      </MotionConfig>
    </LazyMotion>
  )
}

function Conteudo() {
  const situacao = useSessao((s) => s.situacao)
  const contaId = useSessao((s) => s.conta?.id ?? null)
  const demonstrando = useLoja((s) => s.demonstracao)
  const [demoPronta, setDemoPronta] = useState(import.meta.env.VITE_DEMONSTRACAO !== 'true')
  const desktop = useDesktop()
  const rota = useRota()
  useEffect(() => {
    if (import.meta.env.VITE_DEMONSTRACAO === 'true') {
      let ativo = true
      void import('./dados/exemplo').then(({ iniciarDemonstracao }) => {
        if (!ativo) return
        iniciarDemonstracao()
        setDemoPronta(true)
      })
      return () => {
        ativo = false
      }
    }
    void useSessao.getState().carregar()
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') void useSessao.getState().revalidar()
    }
    document.addEventListener('visibilitychange', aoVoltar)
    window.addEventListener('focus', aoVoltar)
    return () => {
      document.removeEventListener('visibilitychange', aoVoltar)
      window.removeEventListener('focus', aoVoltar)
    }
  }, [])

  if (import.meta.env.VITE_DEMONSTRACAO === 'true') {
    if (!demoPronta || !demonstrando) {
      return (
        <main className="grid h-full place-items-center bg-superficie-fundo">
          <p role="status" className="text-texto-apagado texto-corpo">
            Carregando...
          </p>
        </main>
      )
    }
    return <Portal key="demonstracao" />
  }

  if (situacao === 'dentro') return <Portal key={contaId ?? 'conta'} />
  if (desktop) return situacao === 'carregando' ? <Carregamento sessao /> : <Entrar />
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
  const caminho = desktop ? TELAS[rotaDesktop] : TELAS_MOBILE[rota]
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
                <TelaSobDemanda
                  carregar={carregarTelas[caminho]}
                  repetir={repetirTelas[caminho]}
                  fallback={desktop ? <Carregamento /> : <Carregando rota={rota} />}
                />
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
