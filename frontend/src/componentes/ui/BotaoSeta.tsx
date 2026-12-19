import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn'

type Tipo = 'claro' | 'primario' | 'ciano'

const FUNDO: Record<Tipo, string> = { claro: 'bg-neutro-claro', primario: 'bg-marca-amarelo', ciano: 'bg-marca-ciano' }
const SETA: Record<Tipo, string> = { claro: 'text-neutro-claro', primario: 'text-marca-amarelo', ciano: 'text-marca-ciano' }

const classe = (tipo: Tipo, className?: string) =>
  cn(
    'group inline-flex h-[60px] items-center justify-between gap-4 rounded-full py-2 pr-2 pl-7 text-texto-sobre-cor texto-botao-grande transition-[filter,transform] hover:brightness-95 active:scale-[0.98] disabled:opacity-50 motion-reduce:active:scale-100',
    FUNDO[tipo],
    className,
  )

function Seta({ tipo }: { tipo: Tipo }) {
  return (
    <span aria-hidden className={cn('grid size-11 shrink-0 place-items-center rounded-full bg-texto-sobre-cor text-lg', SETA[tipo])}>
      <span className="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none">→</span>
    </span>
  )
}

/** Botão com seta: a ação principal de uma tela, com o círculo escuro e a seta na cor do botão. */
export function BotaoSeta({ tipo = 'claro', className, children, type = 'button', ...props }: ComponentProps<'button'> & { tipo?: Tipo }) {
  return (
    <button type={type} className={classe(tipo, className)} {...props}>
      {children}
      <Seta tipo={tipo} />
    </button>
  )
}

/** O mesmo visual do Botão com seta, para um link. */
export function LinkBotaoSeta({ tipo = 'claro', className, children, ...props }: ComponentProps<'a'> & { tipo?: Tipo }) {
  return (
    <a className={classe(tipo, className)} {...props}>
      {children}
      <Seta tipo={tipo} />
    </a>
  )
}
