import { Animado } from '@/componentes/icones/Animado'
import { PlusIcon } from '@/componentes/icones/plus'
import type { RotaDesktop } from '@/estado/rota'
import { useTela } from '@/estado/tela'
import { Busca } from './Busca'
import { useCabecalho } from './resumo'
import { Botao } from './ui/Botao'

const NOME: Record<RotaDesktop, string> = {
  hoje: 'Hoje',
  candidaturas: 'Candidaturas',
  fila: 'Fila do robô',
  agenda: 'Agenda',
  analises: 'Análises',
  mentor: 'Mentor IA',
  integracoes: 'Integrações',
  perfil: 'Perfil',
}

/** Topo do painel do desktop: onde a pessoa está, o título da tela com o resumo, a busca e a nova candidatura. */
export function Topo({ rota = 'hoje' }: { rota?: RotaDesktop }) {
  const abrir = useTela((s) => s.abrir)
  const { titulo, resumo, cor } = useCabecalho(rota)
  return (
    <header className="relative z-20 flex items-start gap-x-4 px-8 py-6">
      <div className="min-w-0 flex-1">
        <p className="text-texto-apagado texto-micro">
          FastApply
          <span aria-hidden className="mx-2">
            ›
          </span>
          <span className="text-texto-suave">{NOME[rota]}</span>
        </p>
        <h1 className="mt-0.5 leading-[1.15] text-texto-principal titulo-tela">{titulo}</h1>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-texto-apagado texto-legenda">
          <span aria-hidden className="mr-1 size-2 rounded-full" style={{ background: cor ?? 'var(--status-verde)' }} />
          {resumo.map((parte, i) => (
            <span key={parte}>
              {i > 0 && (
                <span aria-hidden className="mr-1.5">
                  ·
                </span>
              )}
              {parte}
            </span>
          ))}
        </p>
      </div>

      <div className="flex min-w-0 items-center justify-end gap-2.5 pt-2">
        <span className="hidden text-texto-fraco texto-detalhe 2xl:block">Dados de exemplo</span>
        <Busca />
        <Botao onClick={(e) => abrir({ tipo: 'nova' }, e.currentTarget)}>
          <Animado icone={PlusIcon} className="size-[18px]" />
          Nova candidatura
        </Botao>
      </div>
    </header>
  )
}
