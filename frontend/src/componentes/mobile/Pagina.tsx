import type { ReactNode } from 'react'
import { irPara } from '@/estado/rota'
import { cn } from '@/lib/cn'
import { BotaoRedondo } from '../ui/BotaoRedondo'

type Titulo = { titulo: string; resumo?: ReactNode; voltar?: boolean }

/** Título da tela no mobile. As telas sem aba abrem a partir do Perfil, então o voltar leva para lá. */
export function Cabecalho({ titulo, resumo, voltar = false }: Titulo) {
  return (
    <header className="pb-[15px]">
      {voltar && <BotaoRedondo acao="voltar" aria-label="Voltar para o Perfil" onClick={() => irPara('perfil')} className="mb-3" />}
      <h1 className="text-texto-principal titulo-tela">{titulo}</h1>
      {resumo && <div className="mt-[3px] text-texto-apagado texto-legenda">{resumo}</div>}
    </header>
  )
}

/** Casca das telas do mobile: as margens, a área segura do aparelho e a folga para o fim não ficar atrás da barra de abas. */
export function Pagina({ titulo, resumo, voltar = false, topo, children }: Partial<Titulo> & { topo?: ReactNode; children: ReactNode }) {
  return (
    <div
      className={cn(
        'mx-auto max-w-[640px] px-4 pt-[calc(env(safe-area-inset-top)+12px)]',
        voltar ? 'pb-[calc(env(safe-area-inset-bottom)+24px)]' : 'pb-[calc(max(16px,env(safe-area-inset-bottom))+92px)]',
      )}
    >
      {topo}
      {titulo && <Cabecalho titulo={titulo} resumo={resumo} voltar={voltar} />}
      {children}
    </div>
  )
}
