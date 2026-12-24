import { useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useState } from 'react'
import { Bumerangue } from './Marca'

type Props = {
  variante?: 'abertura' | 'tela'
  atrasoMs?: number
}

const TEMPOS = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1]

function BumerangueVoador({ opacidade = 1, atrasoSegundos = 0 }: { opacidade?: number; atrasoSegundos?: number }) {
  const transicaoDaTrajetoria = {
    duration: 1.4,
    repeat: Number.POSITIVE_INFINITY,
    ease: 'linear' as const,
    times: TEMPOS,
    delay: atrasoSegundos,
  }

  return (
    <m.div
      aria-hidden
      className="absolute text-marca-ciano-vivo will-change-transform"
      initial={{ x: '-42vw', y: '0vh', scale: 0.64, opacity: 0, rotate: 0 }}
      animate={{
        x: [
          '-42vw',
          '-36.5vw',
          '-29.7vw',
          '-22.7vw',
          '-16.7vw',
          '-11.3vw',
          '-6.2vw',
          '-1.6vw',
          '2.7vw',
          '6.7vw',
          '11.9vw',
          '17.8vw',
          '23vw',
          '26.4vw',
          '26.8vw',
          '24.2vw',
          '19.7vw',
          '14.1vw',
          '8.4vw',
          '3.4vw',
          '0vw',
        ],
        y: [
          '0vh',
          '-2.6vh',
          '-6.3vh',
          '-10.1vh',
          '-13.1vh',
          '-16.2vh',
          '-19.3vh',
          '-21.9vh',
          '-23.6vh',
          '-23.9vh',
          '-22.6vh',
          '-20vh',
          '-17vh',
          '-14.3vh',
          '-12.3vh',
          '-10.3vh',
          '-8.2vh',
          '-6.1vh',
          '-3.9vh',
          '-1.9vh',
          '0vh',
        ],
        scale: [0.64, 0.67, 0.71, 0.74, 0.77, 0.8, 0.82, 0.85, 0.87, 0.87, 0.85, 0.83, 0.8, 0.77, 0.76, 0.77, 0.81, 0.86, 0.92, 0.97, 1],
        opacity: [0, ...Array.from({ length: 19 }, () => opacidade), 0],
        rotate: [0, -1080],
      }}
      transition={{
        x: transicaoDaTrajetoria,
        y: transicaoDaTrajetoria,
        scale: transicaoDaTrajetoria,
        opacity: transicaoDaTrajetoria,
        rotate: {
          duration: 1.4,
          repeat: Number.POSITIVE_INFINITY,
          ease: 'linear',
          delay: atrasoSegundos,
        },
      }}
    >
      <Bumerangue className="w-[110px] sm:w-[150px]" />
    </m.div>
  )
}

function Abertura() {
  const reduzirMovimento = useReducedMotion()

  return (
    <main
      role="status"
      aria-live="polite"
      data-movimento={reduzirMovimento ? 'reduzido' : 'animado'}
      className="grid h-full place-items-center overflow-hidden bg-superficie-fundo px-6"
    >
      <div className="grid justify-items-center">
        <div className="relative grid h-[340px] w-full place-items-center sm:h-[400px]">
          {reduzirMovimento ? (
            <Bumerangue className="relative z-10 w-[110px] text-marca-ciano-vivo sm:w-[150px]" />
          ) : (
            <>
              <BumerangueVoador opacidade={0.1} atrasoSegundos={0.16} />
              <BumerangueVoador opacidade={0.25} atrasoSegundos={0.08} />
              <BumerangueVoador />
            </>
          )}
        </div>

        <p className="font-titulo text-[32px] leading-none font-semibold text-texto-principal sm:text-[40px]">FastApply</p>
        <p className="mt-4 text-texto-apagado texto-corpo">Preparando seu robô</p>
      </div>
    </main>
  )
}

function BumerangueGirando({ opacidade = 1, atrasoSegundos = 0 }: { opacidade?: number; atrasoSegundos?: number }) {
  return (
    <m.div
      aria-hidden
      className="absolute text-marca-ciano-vivo will-change-transform"
      initial={{ rotate: 0, opacity: 0 }}
      animate={{ rotate: [0, -1080], opacity: opacidade }}
      transition={{
        rotate: {
          duration: 1.4,
          repeat: Number.POSITIVE_INFINITY,
          ease: 'linear',
          delay: atrasoSegundos,
        },
        opacity: { duration: 0.01, delay: atrasoSegundos },
      }}
    >
      <Bumerangue className="w-[82px]" />
    </m.div>
  )
}

function Tela() {
  const reduzirMovimento = useReducedMotion()

  return (
    <div role="status" aria-live="polite" data-movimento={reduzirMovimento ? 'reduzido' : 'animado'} className="flex h-full flex-col gap-4 p-4 sm:p-6">
      <div aria-hidden className="grid gap-4">
        <div className="h-6 w-44 rounded-full bg-superficie-elevada" />
        <div className="h-11 w-full max-w-[360px] rounded-bloco bg-superficie-elevada" />
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="h-[110px] rounded-[24px] bg-superficie-elevada" />
          ))}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 place-items-center rounded-[24px] bg-superficie-cartao px-6 py-10">
        <div className="grid justify-items-center gap-3.5 text-center">
          <div className="relative grid size-24 place-items-center">
            {reduzirMovimento ? (
              <Bumerangue className="w-[82px] text-marca-ciano-vivo" />
            ) : (
              <>
                <BumerangueGirando opacidade={0.12} atrasoSegundos={0.16} />
                <BumerangueGirando opacidade={0.3} atrasoSegundos={0.08} />
                <BumerangueGirando />
              </>
            )}
          </div>
          <p className="font-semibold text-texto-principal texto-corpo">Buscando suas candidaturas</p>
          <p className="text-texto-apagado texto-legenda">Leva só um instante.</p>
        </div>
      </div>
    </div>
  )
}

export function CarregamentoBumerangue({ variante = 'abertura', atrasoMs = 0 }: Props) {
  const [visivel, setVisivel] = useState(atrasoMs === 0)

  useEffect(() => {
    if (atrasoMs === 0) {
      setVisivel(true)
      return
    }

    const relogio = setTimeout(() => setVisivel(true), atrasoMs)
    return () => clearTimeout(relogio)
  }, [atrasoMs])

  if (!visivel) return null

  return variante === 'abertura' ? <Abertura /> : <Tela />
}
