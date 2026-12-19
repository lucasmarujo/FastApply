import { useMemo, useState } from 'react'
import { COR_GRAFICO } from '@/componentes/Graficos'
import { Pagina } from '@/componentes/mobile/Pagina'
import { plural } from '@/componentes/resumo'
import { Botao } from '@/componentes/ui/Botao'
import { Etapa } from '@/componentes/ui/Etapa'
import type { Candidatura, Entrevista } from '@/dominio/tipos'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'
import { cn } from '@/lib/cn'
import { diasEntre, hora, inicioDoDia } from '@/lib/datas'
import { diaCurto, duracao } from '@/lib/formato'

const nomeDoDia = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' })
const diaLongo = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })

type Conversa = { entrevista: Entrevista; candidatura: Candidatura }

/** "Conversa com RH" na Garoa vira "RH na Garoa", que cabe no celular. */
function nomeCurto({ entrevista, candidatura }: Conversa) {
  const tipo = entrevista.titulo.replace(/^(conversa com|conversa|entrevista)\s+/i, '')
  return `${tipo.charAt(0).toUpperCase()}${tipo.slice(1)} na ${candidatura.empresa}`
}

/** As semanas de segunda a domingo, da atual até a da última conversa. */
export function semanasAte(ultima: number, agora: number): number[][] {
  const hoje = new Date(inicioDoDia(agora))
  const segunda = hoje.getDate() - ((hoje.getDay() + 6) % 7)
  const dia = (n: number) => new Date(hoje.getFullYear(), hoje.getMonth(), segunda + n).getTime()
  const semanas: number[][] = []
  do {
    const inicio = semanas.length * 7
    semanas.push(Array.from({ length: 7 }, (_, i) => dia(inicio + i)))
  } while (dia(semanas.length * 7) <= ultima)
  return semanas
}

/** Agenda no mobile (M04): a semana, a próxima conversa em destaque e as outras embaixo. */
export default function Agenda() {
  const entrevistas = useLoja((s) => s.entrevistas)
  const candidaturas = useLoja((s) => s.candidaturas)
  const [dia, setDia] = useState<number | null>(null)
  const agora = Date.now()
  const conversas = useMemo(() => {
    const porId = new Map(candidaturas.map((c) => [c.id, c]))
    return entrevistas
      .flatMap((entrevista): Conversa[] => {
        const candidatura = porId.get(entrevista.candidaturaId)
        return candidatura ? [{ entrevista, candidatura }] : []
      })
      .sort((a, b) => a.entrevista.inicio - b.entrevista.inicio)
  }, [entrevistas, candidaturas])
  const futuras = conversas.filter(({ entrevista }) => entrevista.inicio > agora)
  const ultima = futuras.at(-1)?.entrevista.inicio ?? agora
  const [destaque, ...depois] = futuras
  const lista = dia === null ? depois : conversas.filter(({ entrevista }) => inicioDoDia(entrevista.inicio) === dia)
  const dias = diasEntre(agora, ultima)
  const prazo = dias === 0 ? 'hoje' : dias === 1 ? 'até amanhã' : `nos próximos ${dias} dias`

  return (
    <Pagina titulo="Agenda" resumo={destaque ? `${plural(futuras.length, 'conversa', 'conversas')} ${prazo}` : 'Nenhuma conversa marcada'}>
      <Semanas semanas={semanasAte(ultima, agora)} conversas={conversas} dia={dia} escolher={setDia} />
      {dia === null && destaque && <Destaque conversa={destaque} />}
      {dia !== null && (
        <div className="mt-3 flex items-center justify-between gap-3">
          <h2 className="text-texto-principal titulo-card">{diaCurto(dia)}</h2>
          <Botao tipo="fantasma" tamanho="p" onClick={() => setDia(null)}>
            Ver todos os dias
          </Botao>
        </div>
      )}
      {dia === null && depois.length > 0 && <h2 className="mt-5 text-texto-principal titulo-card">Depois</h2>}
      {lista.length > 0 && <Lista conversas={lista} />}
      {lista.length === 0 && (dia !== null || !destaque) && (
        <p className="mt-3 rounded-[20px] bg-superficie-cartao p-6 text-center text-texto-apagado texto-corpo">Nenhuma conversa marcada.</p>
      )}
    </Pagina>
  )
}

type PropsSemanas = { semanas: number[][]; conversas: Conversa[]; dia: number | null; escolher(dia: number | null): void }

/** Uma semana por vez. As próximas ficam ao lado: é só arrastar. */
function Semanas({ semanas, conversas, dia, escolher }: PropsSemanas) {
  const hoje = inicioDoDia(Date.now())
  const marcados = new Map(conversas.map(({ entrevista, candidatura }) => [inicioDoDia(entrevista.inicio), candidatura.etapa]))
  return (
    <div role="group" aria-label="Dias" className="-mx-4 flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]">
      {semanas.map((dias) => (
        <div key={dias[0]} className="flex w-full shrink-0 snap-start justify-between px-4 pb-2.5">
          {dias.map((d) => {
            const etapa = marcados.get(d)
            const ativo = d === dia
            return (
              <button
                key={d}
                type="button"
                aria-pressed={ativo}
                aria-label={`${diaLongo.format(d)}${etapa ? ', tem conversa' : ''}`}
                onClick={() => escolher(ativo ? null : d)}
                className="grid w-10 justify-items-center gap-1.5"
              >
                <span className="text-texto-apagado texto-detalhe">{nomeDoDia.format(d).replace('.', '')}</span>
                <span
                  className={cn(
                    'grid size-10 place-items-center rounded-full tabular-nums texto-rotulo',
                    ativo ? 'bg-marca-amarelo text-texto-sobre-cor' : d === hoje ? 'bg-neutro-claro text-texto-sobre-cor' : 'text-texto-principal',
                  )}
                >
                  {new Date(d).getDate()}
                </span>
                <span className="size-[5px] rounded-full" style={{ background: etapa ? COR_GRAFICO[etapa] : 'transparent' }} />
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function Destaque({ conversa }: { conversa: Conversa }) {
  const abrir = useTela((s) => s.abrir)
  const { entrevista: e, candidatura: c } = conversa
  return (
    <section aria-label="Próxima conversa" className="mt-1.5 rounded-[28px] bg-marca-rosa p-5 pt-4 pb-3.5 text-texto-sobre-cor">
      <div className="flex items-center justify-between gap-2">
        <p className="texto-rotulo-medio">
          {diaCurto(e.inicio)} · {hora(e.inicio)}
        </p>
        <Etapa etapa={c.etapa} className="bg-texto-sobre-cor text-neutro-branco" />
      </div>
      <h2 className="mt-1.5 break-words titulo-destaque">{nomeCurto(conversa)}</h2>
      <p className="mt-px texto-legenda">
        Conversa de {duracao(e.minutos)} · {c.cargo}
      </p>
      <Botao tipo="escuro" tamanho="p" className="mt-2" onClick={(ev) => abrir({ tipo: 'candidatura', id: c.id }, ev.currentTarget)}>
        Preparar
      </Botao>
    </section>
  )
}

function Lista({ conversas }: { conversas: Conversa[] }) {
  const abrir = useTela((s) => s.abrir)
  return (
    <ol className="mt-[11px] grid gap-2">
      {conversas.map((conversa) => {
        const { entrevista: e, candidatura: c } = conversa
        return (
          <li key={e.id}>
            <button
              type="button"
              onClick={(ev) => abrir({ tipo: 'candidatura', id: c.id }, ev.currentTarget)}
              className="flex min-h-[74px] w-full items-center gap-3 rounded-[20px] bg-superficie-cartao px-4 py-3 text-left"
            >
              <span className="w-[68px] shrink-0">
                <b className="block text-texto-principal titulo-hora">{hora(e.inicio)}</b>
                <span className="block text-texto-apagado texto-detalhe">{duracao(e.minutos)}</span>
              </span>
              <span className="min-w-0 flex-1">
                <b className="block break-words text-texto-principal texto-corpo-forte">{nomeCurto(conversa)}</b>
                <span className="mt-1 block text-texto-apagado texto-legenda">{diaCurto(e.inicio)}</span>
              </span>
              <Etapa etapa={c.etapa} />
            </button>
          </li>
        )
      })}
    </ol>
  )
}
