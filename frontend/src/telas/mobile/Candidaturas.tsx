import { useVirtualizer } from '@tanstack/react-virtual'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Animado } from '@/componentes/icones/Animado'
import { SearchIcon } from '@/componentes/icones/search'
import { Pagina } from '@/componentes/mobile/Pagina'
import { Botao } from '@/componentes/ui/Botao'
import { Chip } from '@/componentes/ui/Chip'
import { FUNDO_DA_ETAPA, PONTO_DA_ETAPA } from '@/componentes/ui/Etapa'
import { agruparPorEtapa } from '@/dominio/funil'
import { type Candidatura, ETAPAS, NOME_ETAPA } from '@/dominio/tipos'
import { abrirBusca } from '@/estado/busca'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'
import { cn } from '@/lib/cn'
import { dataCurta, diasEntre, haQuanto } from '@/lib/datas'
import { quando } from '@/lib/formato'

const ALTURA = 116
const ESPACO = 12

/** Candidaturas no mobile (M02): a busca, as etapas e uma coluna só de cartões. */
export default function Candidaturas() {
  const demonstracao = useLoja((s) => s.demonstracao)
  const candidaturas = useLoja((s) => s.candidaturas)
  const { estado, total, totalPaginas } = useLoja((s) => s.listaCandidaturas)
  const listar = useLoja((s) => s.listarCandidaturas)
  const [pagina, setPagina] = useState(1)
  const entrevistas = useLoja((s) => s.entrevistas)
  const { etapa, filtrarEtapa } = useTela()
  useEffect(() => {
    if (!demonstracao) void listar({ pagina, limite: 20, etapa: etapa === 'todas' ? undefined : etapa })
  }, [demonstracao, listar, pagina, etapa])
  useEffect(() => useLoja.getState().cancelarListagem, [])
  useEffect(() => {
    if (estado === 'pronta' && pagina > Math.max(1, totalPaginas)) setPagina(Math.max(1, totalPaginas))
  }, [estado, pagina, totalPaginas])
  const vivas = useMemo(() => candidaturas.filter((c) => !c.arquivada), [candidaturas])
  const grupos = useMemo(() => agruparPorEtapa(vivas), [vivas])
  const proxima = useMemo(() => {
    const agora = Date.now()
    const mapa = new Map<string, number>()
    for (const e of entrevistas) if (e.inicio > agora) mapa.set(e.candidaturaId, Math.min(e.inicio, mapa.get(e.candidaturaId) ?? Number.MAX_VALUE))
    return mapa
  }, [entrevistas])
  // Quem tem entrevista marcada vem antes, da mais próxima para a mais longe. Depois, o que mudou por último.
  const mostradas = useMemo(() => {
    const ordem = (c: Candidatura) => proxima.get(c.id) ?? Number.MAX_VALUE
    return [...(etapa === 'todas' ? vivas : grupos[etapa])].sort((a, b) => ordem(a) - ordem(b) || b.atualizadaEm - a.atualizadaEm)
  }, [vivas, grupos, etapa, proxima])

  return (
    <Pagina
      titulo="Candidaturas"
      resumo={
        demonstracao ? `${vivas.length} no total, ${vivas.length - grupos.recusada.length} ativas` : `${total} no resultado, ${vivas.length} nesta página`
      }
    >
      {!demonstracao && <p className="text-texto-apagado texto-detalhe">Contagens das etapas nesta página</p>}
      <button
        type="button"
        onClick={(e) => {
          // No Safari, tocar no botão não dá foco a ele, e a busca não saberia para onde voltar.
          e.currentTarget.focus()
          abrirBusca()
        }}
        className="flex h-11 w-full items-center gap-2.5 rounded-full bg-superficie-cartao px-4 text-left text-texto-apagado texto-campo"
      >
        <Animado icone={SearchIcon} className="size-4" />
        <span>
          <span className="sr-only">Buscar: </span>Empresa ou cargo
        </span>
      </button>

      <div role="group" aria-label="Filtrar por etapa" className="-mx-4 mt-3.5 flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
        {ETAPAS.map((e) => {
          const ativa = e === etapa
          return (
            <button
              key={e}
              type="button"
              aria-pressed={ativa}
              onClick={() => {
                filtrarEtapa(ativa ? 'todas' : e)
                setPagina(1)
              }}
              className={cn(
                'flex h-[34px] shrink-0 items-center gap-[7px] rounded-full whitespace-nowrap tabular-nums',
                ativa ? 'bg-neutro-claro px-4 text-texto-sobre-cor texto-botao' : 'bg-superficie-elevada pr-3 pl-2.5 text-texto-principal texto-detalhe-forte',
              )}
            >
              {!ativa && <span aria-hidden className="size-2 rounded-full" style={{ background: PONTO_DA_ETAPA[e] }} />}
              {NOME_ETAPA[e]} <span>{grupos[e].length}</span>
            </button>
          )
        })}
      </div>

      {!demonstracao && (estado === 'inicial' || estado === 'carregando') && <p role="status">Carregando candidaturas…</p>}
      {!demonstracao && estado === 'erro' && (
        <div role="alert">
          <p>Não foi possível carregar as candidaturas.</p>
          <Botao onClick={() => void listar({ pagina, limite: 20, etapa: etapa === 'todas' ? undefined : etapa })}>Tentar de novo</Botao>
        </div>
      )}
      {(demonstracao || estado === 'pronta') &&
        (mostradas.length === 0 ? (
          <div className="mt-4 rounded-cartao bg-superficie-cartao p-10 text-center">
            <p className="text-texto-principal titulo-card">Nada por aqui</p>
            <p className="mt-1 text-texto-apagado texto-corpo">Nenhuma candidatura nesta etapa.</p>
          </div>
        ) : (
          <Cartoes candidaturas={mostradas} proxima={proxima} />
        ))}
      {!demonstracao && estado === 'pronta' && totalPaginas > 1 && (
        <nav aria-label="Paginação das candidaturas" className="mt-4 flex items-center justify-center gap-2">
          <Botao tipo="fantasma" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>
            Anterior
          </Botao>
          <span>
            Página {pagina} de {totalPaginas}
          </span>
          <Botao tipo="fantasma" disabled={pagina >= totalPaginas} onClick={() => setPagina(pagina + 1)}>
            Próxima
          </Botao>
        </nav>
      )}
    </Pagina>
  )
}

/** Só desenha os cartões perto da área visível. Quem rola é a página inteira, não a lista. */
function Cartoes({ candidaturas, proxima }: { candidaturas: Candidatura[]; proxima: Map<string, number> }) {
  const lista = useRef<HTMLUListElement>(null)
  const [margem, setMargem] = useState(0)
  useLayoutEffect(() => {
    const el = lista.current
    const rolagem = el?.closest('main')
    if (el && rolagem) setMargem(el.getBoundingClientRect().top - rolagem.getBoundingClientRect().top + rolagem.scrollTop)
  }, [])
  const virtual = useVirtualizer({
    count: candidaturas.length,
    getScrollElement: () => lista.current?.closest('main') ?? null,
    estimateSize: () => ALTURA + ESPACO,
    overscan: 4,
    scrollMargin: margem,
    getItemKey: (i) => candidaturas[i].id,
  })
  return (
    <ul ref={lista} className="relative mt-4" style={{ height: virtual.getTotalSize() - ESPACO }}>
      {virtual.getVirtualItems().map((item) => {
        const c = candidaturas[item.index]
        return (
          <li key={item.key} className="absolute inset-x-0 top-0" style={{ transform: `translateY(${item.start - margem}px)` }}>
            <Cartao candidatura={c} entrevista={proxima.get(c.id)} />
          </li>
        )
      })}
    </ul>
  )
}

function avisoDe(c: Candidatura, entrevista?: number): string | null {
  if (entrevista) return `Entrevista ${quando(entrevista).replace(/^./, (letra) => letra.toLowerCase())}`
  const recente = c.etapa !== 'enviada' && c.etapa !== 'recusada' && diasEntre(c.atualizadaEm, Date.now()) <= 1
  return recente ? `Avançou ${haQuanto(c.atualizadaEm)}` : null
}

const Cartao = memo(function Cartao({ candidatura: c, entrevista }: { candidatura: Candidatura; entrevista?: number }) {
  const abrir = useTela((s) => s.abrir)
  const aviso = avisoDe(c, entrevista)
  return (
    <button
      type="button"
      onClick={(e) => abrir({ tipo: 'candidatura', id: c.id }, e.currentTarget)}
      className="relative flex w-full flex-col rounded-bloco px-3.5 pt-11 text-left text-texto-sobre-cor"
      style={{ height: ALTURA, background: FUNDO_DA_ETAPA[c.etapa] }}
    >
      <span className="absolute top-2.5 left-3 flex h-[22px] items-center">
        {aviso ? (
          <Chip tipo="alerta" className="px-2.5">
            {aviso}
          </Chip>
        ) : (
          <span className="px-0.5 text-texto-sobre-cor-suave texto-detalhe-medio">{dataCurta(c.atualizadaEm)}</span>
        )}
      </span>
      <span aria-hidden className="absolute top-2.5 right-3 texto-corpo">
        →
      </span>
      <b className="block w-full truncate texto-corpo-forte">{c.empresa}</b>
      <span className="block w-full truncate text-texto-sobre-cor-suave texto-legenda">{c.cargo}</span>
      <span className="mt-[9px] block text-texto-sobre-cor-suave tabular-nums texto-detalhe-medio">
        {c.plataforma} · {c.aderencia === null ? 'Sem avaliação' : `${c.aderencia}/10`}
      </span>
      <span
        aria-hidden
        className="absolute right-3.5 bottom-2 grid size-6 place-items-center rounded-full bg-texto-sobre-cor text-neutro-branco texto-micro-forte"
      >
        {c.empresa.charAt(0).toUpperCase()}
      </span>
    </button>
  )
})
