import { AnimatePresence, type PanInfo, useDragControls, useIsPresent, type Variants } from 'motion/react'
import * as m from 'motion/react-m'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { useDesktop } from '@/estado/largura'
import { cn } from '@/lib/cn'
import { Alca } from './Alca'
import { useDialogoAberto } from './dialogoAberto'

/**
 * central: o modal no meio da tela (D01), que no mobile vira folha de baixo com alça (M11).
 * lateral: o painel colado à direita (D03), que no mobile ocupa a tela inteira (M07).
 * alerta: a pergunta curta, no meio da tela também no mobile (M14).
 */
export type FormaDoDialogo = 'central' | 'lateral' | 'alerta'

type Props = {
  aberto: boolean
  aoFechar: () => void
  forma: FormaDoDialogo
  /** id do título dentro do conteúdo, que dá o nome do diálogo para o leitor de tela */
  rotulo: string
  /** quem abriu, para receber o foco de volta; sem ele, volta para quem tinha o foco */
  origem?: HTMLElement | null
  className?: string
  children: ReactNode
}

const ARRASTO_PARA_FECHAR = 120

const SAIDA = { type: 'tween', ease: [0.4, 0, 1, 1], duration: 0.18 } as const

const NO_MEIO: Variants = { fora: { opacity: 0, scale: 0.96, y: 12, transition: SAIDA }, dentro: { opacity: 1, scale: 1, y: 0 } }

const NO_MOBILE = { central: 'folha', lateral: 'pagina', alerta: 'alerta' } as const

const ENTRADA: Record<FormaDoDialogo | 'folha' | 'pagina', Variants> = {
  central: NO_MEIO,
  alerta: NO_MEIO,
  lateral: { fora: { x: '100%', transition: SAIDA }, dentro: { x: 0 } },
  folha: { fora: { y: '100%', transition: SAIDA }, dentro: { y: 0 } },
  pagina: { fora: { x: '100%', transition: SAIDA }, dentro: { x: 0 } },
}

const PAINEL: Record<keyof typeof ENTRADA, string> = {
  central: 'w-[min(520px,calc(100%-32px))] max-h-[calc(100dvh-32px)] rounded-[32px]',
  alerta: 'w-[min(358px,calc(100%-32px))] max-h-[calc(100dvh-32px)] rounded-[28px]',
  lateral: 'fixed inset-y-0 right-0 w-[min(712px,100%)] rounded-l-[32px]',
  folha: 'fixed inset-x-0 bottom-0 max-h-[92dvh] rounded-t-[32px] pb-[env(safe-area-inset-bottom)]',
  pagina: 'fixed inset-0 pt-[env(safe-area-inset-top)]',
}

/** Diálogo: modal nativo (foco preso, Esc fecha, fundo inerte) com a entrada e a saída do design. */
export function Dialogo(props: Props) {
  return <AnimatePresence>{props.aberto && <Camada {...props} />}</AnimatePresence>
}

function Camada({ aoFechar, forma, rotulo, origem, className, children }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const tipo = useDesktop() ? forma : NO_MOBILE[forma]
  const arrasto = useDragControls()
  const arrastou = useRef(false)
  const fechar = useRef(aoFechar)
  useLayoutEffect(() => {
    fechar.current = aoFechar
  })

  // Quem recebe o foco de volta. A origem vem primeiro, porque nem todo clique dá foco ao botão (Safari).
  // O foco é lido já na renderização: um campo com autoFocus dentro do diálogo pega o foco antes
  // dos efeitos rodarem, e aí o diálogo guardaria o próprio campo.
  const [antes] = useState(() => origem ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null))
  const presente = useIsPresent()

  useLayoutEffect(() => {
    const el = dialogo.current
    el?.showModal()
    return () => {
      el?.close()
      if (antes?.isConnected && !el?.contains(antes)) antes.focus()
    }
  }, [antes])

  // Durante a saída o diálogo já não conta como aberto: o que estava dentro dele volta para a página.
  useLayoutEffect(() => {
    if (!presente) return
    useDialogoAberto.setState({ dialogo: dialogo.current })
    return () => useDialogoAberto.setState({ dialogo: null })
  }, [presente])

  const soltar = (_: unknown, info: PanInfo) => {
    if (info.offset.y > ARRASTO_PARA_FECHAR || info.velocity.y > 600) fechar.current()
  }

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={rotulo}
      onCancel={(e) => {
        e.preventDefault()
        fechar.current()
      }}
      className="fixed inset-0 m-0 grid h-dvh max-h-none w-full max-w-none place-items-center overflow-hidden bg-transparent p-0 text-texto-principal outline-none backdrop:bg-transparent"
    >
      <m.div
        aria-hidden
        data-testid="veu"
        className="absolute inset-0 bg-superficie-veu"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: SAIDA }}
        onClick={() => fechar.current()}
      />
      <m.div
        variants={ENTRADA[tipo]}
        initial="fora"
        animate="dentro"
        exit="fora"
        drag={tipo === 'folha' ? 'y' : false}
        dragListener={false}
        dragControls={arrasto}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        onDragStart={() => {
          arrastou.current = true
        }}
        onDragEnd={soltar}
        className={cn('relative flex flex-col overflow-hidden bg-superficie-cartao', PAINEL[tipo], className)}
      >
        {tipo === 'folha' && (
          <button
            type="button"
            aria-label="Fechar"
            className="grid h-[35px] w-full shrink-0 cursor-grab touch-none place-items-center active:cursor-grabbing"
            onPointerDown={(e) => {
              arrastou.current = false
              arrasto.start(e)
            }}
            onClick={(e) => {
              // Soltar a alça depois de um arrasto curto também gera um clique, que não pode fechar. No teclado, detail é 0.
              if (e.detail === 0 || !arrastou.current) fechar.current()
            }}
          >
            <Alca />
          </button>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </m.div>
    </dialog>
  )
}
