import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useLoja } from '@/estado/loja'
import { Aviso } from './ui/Aviso'
import { useDialogoAberto } from './ui/dialogoAberto'

const DURACAO_DO_AVISO = 4500

/**
 * O aviso de uma ação (D10): sobe embaixo, no centro, por cima até dos modais, e some sozinho.
 * Com um modal aberto, é desenhado dentro dele, porque fora o "Desfazer" não recebe clique nem foco.
 */
export function Avisos() {
  const aviso = useLoja((s) => s.aviso)
  const avisar = useLoja((s) => s.avisar)
  const camada = useRef<HTMLDivElement>(null)

  const dialogo = useDialogoAberto((s) => s.dialogo)

  // Trocar de lugar recria a camada, que precisa abrir de novo: por isso o diálogo está nas dependências.
  useLayoutEffect(() => {
    if (!aviso) return
    const el = camada.current
    // Reabre a camada para ela ficar acima de um modal aberto depois dela.
    if (el?.matches(':popover-open')) el.hidePopover()
    // Se o diálogo acabou de sair da página, a camada saiu junto: abrir ali derruba a tela. Ela volta em seguida, fora dele.
    if (el?.isConnected) el.showPopover()
  }, [aviso, dialogo])

  useEffect(() => {
    if (!aviso) return
    const relogio = setTimeout(() => avisar(null), DURACAO_DO_AVISO)
    return () => clearTimeout(relogio)
  }, [aviso, avisar])

  const desfazer = aviso?.desfazer
  return createPortal(
    <div id="avisos" ref={camada} popover="manual">
      <AnimatePresence mode="popLayout">
        {aviso && (
          <m.div
            key={aviso.texto}
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, transition: { duration: 0.16 } }}
          >
            <Aviso
              texto={aviso.texto}
              alerta={aviso.alerta}
              acao={
                desfazer
                  ? {
                      nome: 'Desfazer',
                      aoClicar: () => {
                        // Na conta real o desfazer é um pedido à API, e é a loja que avisa quando ele termina.
                        if (desfazer() === undefined) avisar({ texto: 'Ação desfeita' })
                      },
                    }
                  : undefined
              }
            />
          </m.div>
        )}
      </AnimatePresence>
    </div>,
    dialogo ?? document.body,
  )
}
