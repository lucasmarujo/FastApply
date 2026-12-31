import { useEffect, useId, useRef, useState } from 'react'
import { useDesktop } from '@/estado/largura'
import { cn } from '@/lib/cn'
import { Botao } from '../ui/Botao'
import { Dialogo } from '../ui/Dialogo'

const BOTAO = 'h-11 rounded-full px-[22px] texto-rotulo transition-transform active:scale-95'

/** `rotulo` diz o que o botão desconecta quando há vários iguais na tela. */
type Props = { titulo: string; aviso: string; rotulo?: string; onConfirmar(): void; className?: string }

/** Desconectar pede certeza antes: no próprio cartão no desktop (D04), num diálogo à frente da tela no mobile (M14). */
export function Desconectar(props: Props) {
  return useDesktop() ? <NoCartao {...props} /> : <NoDialogo {...props} />
}

function NoDialogo({ titulo, aviso, rotulo, onConfirmar, className }: Props) {
  const [aberto, setAberto] = useState(false)
  const id = useId()
  const fechar = () => setAberto(false)
  return (
    <>
      <button
        type="button"
        aria-label={rotulo}
        aria-haspopup="dialog"
        onClick={() => setAberto(true)}
        className={cn(BOTAO, 'bg-neutro-branco text-texto-sobre-cor', className)}
      >
        Desconectar
      </button>
      <Dialogo aberto={aberto} aoFechar={fechar} forma="alerta" rotulo={id}>
        <div className="p-7 max-[359px]:p-5">
          <h2 id={id} className="break-words text-texto-principal titulo-card">
            {titulo}
          </h2>
          <p className="mt-2 break-words text-texto-apagado texto-corpo">{aviso}</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Botao tipo="fantasma" onClick={fechar} className="max-[359px]:px-4">
              Deixar ligado
            </Botao>
            <Botao
              tipo="perigo"
              onClick={() => {
                fechar()
                onConfirmar()
              }}
              className="max-[359px]:px-4"
            >
              Desconectar
            </Botao>
          </div>
        </div>
      </Dialogo>
    </>
  )
}

/** Explica o que acontece e deixa o "Deixar ligado" com o foco. */
function NoCartao({ aviso, rotulo, onConfirmar, className }: Props) {
  const [certeza, setCerteza] = useState(false)
  const ficar = useRef<HTMLButtonElement>(null)
  const abrir = useRef<HTMLButtonElement>(null)
  const perguntou = useRef(false)
  useEffect(() => {
    if (certeza) ficar.current?.focus()
    else if (perguntou.current) abrir.current?.focus()
    perguntou.current = certeza
  }, [certeza])
  if (!certeza)
    return (
      <button
        ref={abrir}
        type="button"
        aria-label={rotulo}
        onClick={() => setCerteza(true)}
        className={cn(BOTAO, 'bg-neutro-branco text-texto-sobre-cor', className)}
      >
        Desconectar
      </button>
    )
  return (
    <div className="w-full rounded-bloco bg-texto-sobre-cor p-4 text-neutro-branco">
      <p className="mb-3 break-words texto-legenda">{aviso}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setCerteza(false)
            onConfirmar()
          }}
          className={cn(BOTAO, 'bg-status-coral text-texto-sobre-cor')}
        >
          Desconectar
        </button>
        <button ref={ficar} type="button" onClick={() => setCerteza(false)} className={cn(BOTAO, 'bg-neutro-branco text-texto-sobre-cor')}>
          Deixar ligado
        </button>
      </div>
    </div>
  )
}
