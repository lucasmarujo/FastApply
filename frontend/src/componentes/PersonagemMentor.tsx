import { useMotionValue } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useRef } from 'react'

/** Silhueta e olhos do arquivo design/marca/ia.svg. */
export function PersonagemMentor() {
  const rosto = useRef<SVGSVGElement>(null)
  const x = useMotionValue(0)
  const y = useMotionValue(0)

  useEffect(() => {
    const movimentoReduzido = window.matchMedia('(prefers-reduced-motion: reduce)')
    const acompanhar = (evento: PointerEvent) => {
      if (movimentoReduzido.matches || evento.pointerType !== 'mouse' || !rosto.current) return
      const { left, top, width, height } = rosto.current.getBoundingClientRect()
      if (!width || !height) return
      const dx = evento.clientX - (left + width * 0.6)
      const dy = evento.clientY - (top + height * 0.4)
      const distancia = Math.max(40, Math.hypot(dx, dy))
      x.set((5 * dx) / distancia)
      y.set((5 * dy) / distancia)
    }
    const centralizar = () => {
      x.set(0)
      y.set(0)
    }
    window.addEventListener('pointermove', acompanhar, { passive: true })
    window.addEventListener('blur', centralizar)
    movimentoReduzido.addEventListener('change', centralizar)
    return () => {
      window.removeEventListener('pointermove', acompanhar)
      window.removeEventListener('blur', centralizar)
      movimentoReduzido.removeEventListener('change', centralizar)
      centralizar()
    }
  }, [x, y])

  return (
    <svg ref={rosto} aria-hidden viewBox="0 0 70 66" className="mb-4 w-12 shrink-0">
      <path
        d="M0 35C0 15.67 15.67 0 35 0C54.33 0 70 15.67 70 35V42.58C70 55.51 59.51 66 46.58 66H5C2.24 66 0 63.76 0 61V35Z"
        className="fill-texto-sobre-cor"
      />
      <m.g style={{ x, y }} className="fill-neutro-branco">
        <rect className="animacao-piscar" x="32.9" y="18.5" width="7.7" height="17.5" rx="3.85" />
        <rect className="animacao-piscar" x="44.8" y="18.5" width="7.7" height="17.5" rx="3.85" />
      </m.g>
    </svg>
  )
}
