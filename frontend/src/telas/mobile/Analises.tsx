import { useMemo, useState } from 'react'
import { LogoEmpresa } from '@/componentes/Empresa'
import { Pagina } from '@/componentes/mobile/Pagina'
import { plural } from '@/componentes/resumo'
import { resumo, taxaPorAderencia, taxaPorPlataforma } from '@/dominio/funil'
import { useLoja } from '@/estado/loja'
import { diasEntre } from '@/lib/datas'
import { PERIODOS, type Periodo } from '../Analises'

const porcento = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 })
const ALTURA_MAXIMA = 119
const ALTURA_MINIMA = 6

/** Análises no mobile (M09): a taxa de triagem, a chance pela nota da vaga e quem mais responde. */
export default function Analises() {
  const candidaturas = useLoja((s) => s.candidaturas)
  const [periodo, setPeriodo] = useState<Periodo>('30')
  const recorte = useMemo(
    () => (periodo === 'tudo' ? candidaturas : candidaturas.filter((c) => diasEntre(c.enviadaEm, Date.now()) < Number(periodo))),
    [candidaturas, periodo],
  )
  const { taxaTriagem } = useMemo(() => resumo(recorte), [recorte])
  const faixas = useMemo(() => taxaPorAderencia(recorte), [recorte])
  const maior = Math.max(...faixas.map((f) => f.value))
  const plataformas = useMemo(
    () =>
      taxaPorPlataforma(recorte)
        .map((p) => ({ ...p, enviadas: recorte.filter((c) => c.plataforma === p.id).length }))
        .sort((a, b) => b.enviadas - a.enviadas),
    [recorte],
  )

  return (
    <Pagina
      titulo="Análises"
      voltar
      resumo={
        <label className="relative inline-flex items-center gap-1">
          Período:
          <select
            value={periodo}
            onChange={(e) => setPeriodo(PERIODOS.find((p) => p.valor === e.target.value)?.valor ?? '30')}
            className="-my-2 cursor-pointer appearance-none rounded-md bg-transparent py-2 pr-4 text-texto-principal texto-legenda-media"
          >
            {PERIODOS.map((p) => (
              <option key={p.valor} value={p.valor} className="bg-superficie-cartao">
                {p.nome}
              </option>
            ))}
          </select>
          <span aria-hidden className="pointer-events-none absolute right-0 text-[9px]">
            ▼
          </span>
        </label>
      }
    >
      <section className="rounded-[28px] bg-marca-lima p-5 pb-2 text-texto-sobre-cor">
        <h2 className="texto-rotulo-medio">Viram triagem</h2>
        <div className="flex items-center gap-6">
          <p className="titulo-display">{porcento.format(taxaTriagem)}</p>
          <p className="pt-3 texto-legenda">Alguém respondeu, {periodo === 'tudo' ? 'desde o começo' : `nos últimos ${periodo} dias`}</p>
        </div>
      </section>

      <section className="mt-3 rounded-[28px] bg-superficie-cartao p-5 pb-4">
        <h2 className="text-texto-principal texto-corpo-forte">Chance de triagem pela nota da vaga</h2>
        <ol className="mt-4 flex items-end justify-between px-2">
          {faixas.map((f) => (
            <li key={f.label} className="grid w-10 justify-items-center">
              <span className="text-texto-principal tabular-nums texto-detalhe-forte">
                <span className="sr-only">Nota {f.label}: </span>
                {porcento.format(f.value)}
              </span>
              <span
                aria-hidden
                className="mt-1 w-full rounded-md bg-marca-ciano-claro"
                style={{ height: Math.max(ALTURA_MINIMA, maior === 0 ? 0 : (f.value / maior) * ALTURA_MAXIMA) }}
              />
              <span aria-hidden className="mt-2 whitespace-nowrap text-texto-apagado texto-detalhe">
                {f.label}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <h2 className="mt-5 text-texto-principal titulo-card">Por plataforma</h2>
      <ul className="mt-[11px]">
        {plataformas.map((p) => (
          <li key={p.id} className="flex h-16 items-center gap-3">
            <LogoEmpresa nome={p.label} />
            <span className="min-w-0 flex-1">
              <b className="block text-texto-principal texto-corpo-forte">{p.label}</b>
              <span className="block text-texto-apagado texto-legenda">{plural(p.enviadas, 'enviada', 'enviadas')}</span>
            </span>
            <span className="text-texto-principal tabular-nums texto-rotulo">
              {porcento.format(p.value)}
              <span className="sr-only"> viram triagem</span>
            </span>
          </li>
        ))}
      </ul>
    </Pagina>
  )
}
