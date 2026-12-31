import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Botao } from '@/componentes/ui/Botao'
import { Icone, type NomeIcone } from '@/componentes/ui/Icone'
import { OpcaoSegmentada } from '@/componentes/ui/OpcaoSegmentada'
import { Seletor } from '@/componentes/ui/Seletor'
import { avancou, filtrar } from '@/dominio/funil'
import { ETAPAS, type Etapa, NOME_ETAPA, PLATAFORMAS, type Plataforma } from '@/dominio/tipos'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'

const Quadro = lazy(() => import('@/componentes/Quadro'))
const Lista = lazy(() => import('@/componentes/Lista').then(({ Lista }) => ({ default: Lista })))
const VISOES = [
  { valor: 'quadro', nome: 'Quadro' },
  { valor: 'lista', nome: 'Lista' },
] as const
type Visao = (typeof VISOES)[number]['valor']
const porcento = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 })

const TOM = {
  ciano: 'bg-marca-ciano-chip text-texto-ciano',
  violeta: 'bg-marca-violeta-fundo text-texto-violeta',
  rosa: 'bg-marca-rosa-fundo text-texto-rosa',
  lima: 'bg-marca-lima-fundo text-texto-lima',
} as const

function Numero({ icone, tom, nome, valor }: { icone: NomeIcone; tom: keyof typeof TOM; nome: string; valor: string | number }) {
  return (
    <div className="flex h-11 items-center gap-2 rounded-cartao bg-superficie-cartao px-3">
      <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full max-sm:hidden ${TOM[tom]}`}>
        <Icone nome={icone} />
      </span>
      <span className="min-w-0 truncate text-texto-apagado texto-detalhe">{nome}</span>
      <span className="ml-auto text-texto-principal tabular-nums texto-corpo-forte">{valor}</span>
    </div>
  )
}

export default function Candidaturas() {
  const demonstracao = useLoja((s) => s.demonstracao)
  return demonstracao ? <CandidaturasDemo /> : <CandidaturasReais />
}

export function CandidaturasReais({ recentes = false }: { recentes?: boolean }) {
  const candidaturas = useLoja((s) => s.candidaturas)
  const { estado, total, totalPaginas } = useLoja((s) => s.listaCandidaturas)
  const listar = useLoja((s) => s.listarCandidaturas)
  const abrir = useTela((s) => s.abrir)
  const etapaInicial = useTela((s) => s.etapa)
  const [visao, setVisao] = useState<Visao>(recentes || etapaInicial !== 'todas' ? 'lista' : 'quadro')
  const [etapa, setEtapa] = useState<Etapa | 'todas'>(recentes ? 'todas' : etapaInicial)
  const [plataforma, setPlataforma] = useState<Plataforma | 'todas'>('todas')
  const [busca, setBusca] = useState('')
  const [termo, setTermo] = useState('')
  const [pagina, setPagina] = useState(1)
  // Termo e página mudam juntos, para sair um pedido só.
  const aplicar = useCallback((texto: string) => {
    setTermo(texto)
    setPagina(1)
  }, [])
  useEffect(() => {
    if (busca.trim() === termo) return
    const relogio = setTimeout(() => aplicar(busca.trim()), 300)
    return () => clearTimeout(relogio)
  }, [busca, termo, aplicar])
  const filtros = useMemo(
    () => ({
      busca: termo || undefined,
      etapa: visao === 'lista' && etapa !== 'todas' ? etapa : undefined,
      plataforma: plataforma !== 'todas' ? plataforma : undefined,
      pagina,
      limite: 20,
    }),
    [termo, etapa, plataforma, pagina, visao],
  )

  useEffect(() => {
    void listar(filtros)
  }, [listar, filtros])

  useEffect(() => useLoja.getState().cancelarListagem, [])

  useEffect(() => {
    if (estado === 'pronta' && pagina > Math.max(1, totalPaginas)) setPagina(Math.max(1, totalPaginas))
  }, [estado, pagina, totalPaginas])

  const filtrando = Boolean(filtros.busca || filtros.etapa || filtros.plataforma)
  const limpar = () => {
    setBusca('')
    setTermo('')
    setEtapa('todas')
    setPlataforma('todas')
    setPagina(1)
  }

  return (
    <div className="flex h-full min-h-[420px] flex-col gap-3 px-4 pb-6 lg:px-8">
      {recentes ? (
        <h2 className="text-texto-principal titulo-card">Candidaturas recentes</h2>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <OpcaoSegmentada
            rotulo="Visão"
            opcoes={VISOES}
            valor={visao}
            aoMudar={(valor) => {
              setVisao(valor)
              setPagina(1)
            }}
            className="bg-superficie-cartao"
          />
          <label className="grid gap-1 text-texto-principal texto-detalhe">
            Buscar empresa ou cargo
            <input
              className="rounded-full bg-superficie-cartao px-4 py-2"
              type="search"
              maxLength={200}
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value)
                if (!e.target.value) aplicar('')
              }}
            />
          </label>
          {visao === 'lista' && (
            <Seletor
              id="filtro-etapa"
              rotulo="Etapa"
              valor={etapa}
              aoMudar={(valor) => {
                setEtapa(valor as Etapa | 'todas')
                setPagina(1)
              }}
            >
              <option value="todas">Toda etapa</option>
              {ETAPAS.map((e) => (
                <option key={e} value={e}>
                  {NOME_ETAPA[e]}
                </option>
              ))}
            </Seletor>
          )}
          <Seletor
            id="filtro-plataforma"
            rotulo="Plataforma"
            valor={plataforma}
            aoMudar={(valor) => {
              setPlataforma(valor as Plataforma | 'todas')
              setPagina(1)
            }}
          >
            <option value="todas">Todo site</option>
            {PLATAFORMAS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </Seletor>
        </div>
      )}
      {(estado === 'inicial' || estado === 'carregando') && <p role="status">Carregando candidaturas…</p>}
      {estado === 'erro' && (
        <div role="alert" className="flex items-center gap-3">
          <p>Não foi possível carregar as candidaturas.</p>
          <Botao onClick={() => void listar(filtros)}>Tentar de novo</Botao>
        </div>
      )}
      {estado === 'pronta' && candidaturas.length === 0 && pagina <= Math.max(1, totalPaginas) && (
        <div className="grid flex-1 place-content-center gap-3 rounded-cartao bg-superficie-cartao p-10 text-center">
          <p>{filtrando ? 'Nenhuma candidatura corresponde aos filtros.' : 'Você ainda não tem candidaturas.'}</p>
          {filtrando ? (
            <Botao onClick={limpar}>Limpar filtros</Botao>
          ) : (
            <Botao onClick={(e) => abrir({ tipo: 'nova' }, e.currentTarget)}>Nova candidatura</Botao>
          )}
        </div>
      )}
      {estado === 'pronta' && candidaturas.length > 0 && (
        <>
          <p className="text-texto-apagado texto-detalhe">
            {total} no resultado · {candidaturas.length} nesta página{visao === 'quadro' ? ' · contagens das colunas nesta página' : ''}
          </p>
          <Suspense fallback={<p role="status">Carregando visualização…</p>}>
            {visao === 'quadro' ? (
              <Quadro filtro={`${termo}|${plataforma}|${pagina}`} candidaturas={candidaturas} />
            ) : (
              <Lista candidaturas={candidaturas} paginaDaApi />
            )}
          </Suspense>
        </>
      )}
      {estado === 'pronta' && totalPaginas > 1 && (
        <nav aria-label="Paginação das candidaturas" className="flex items-center justify-center gap-3">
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
    </div>
  )
}

function CandidaturasDemo() {
  const candidaturas = useLoja((s) => s.candidaturas)
  const entrevistas = useLoja((s) => s.entrevistas)
  const etapa = useTela((s) => s.etapa)
  const filtrarEtapa = useTela((s) => s.filtrarEtapa)
  const [visao, setVisao] = useState<Visao>(etapa === 'todas' ? 'quadro' : 'lista')
  const [busca, setBusca] = useState('')
  const [plataforma, setPlataforma] = useState('todas')
  const termo = useDeferredValue(busca)
  const filtradas = useMemo(
    () => filtrar(candidaturas, { busca: termo, etapa: visao === 'lista' ? etapa : 'todas', plataforma }),
    [candidaturas, termo, etapa, plataforma, visao],
  )
  const numeros = useMemo(() => {
    const vivas = candidaturas.filter((c) => !c.arquivada)
    const agora = Date.now()
    return {
      total: vivas.length,
      ativas: vivas.filter((c) => c.etapa !== 'recusada').length,
      entrevistas: entrevistas.filter((e) => e.inicio > agora).length,
      resposta: vivas.length === 0 ? 0 : vivas.filter(avancou).length / vivas.length,
    }
  }, [candidaturas, entrevistas])

  return (
    <div className="flex h-full min-h-[420px] flex-col px-4 lg:px-8">
      <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Numero icone="candidaturas" tom="ciano" nome="Candidaturas" valor={numeros.total} />
        <Numero icone="fila" tom="violeta" nome="Ativas" valor={numeros.ativas} />
        <Numero icone="agenda" tom="rosa" nome="Entrevistas" valor={numeros.entrevistas} />
        <Numero icone="analises" tom="lima" nome="Taxa de resposta" valor={porcento.format(numeros.resposta)} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <OpcaoSegmentada rotulo="Visão" opcoes={VISOES} valor={visao} aoMudar={setVisao} className="bg-superficie-cartao" />
        <label className="relative min-w-[200px] flex-1 lg:max-w-[300px]">
          <span className="sr-only">Buscar empresa ou cargo</span>
          <span aria-hidden className="absolute top-1/2 left-4 size-3.5 -translate-y-1/2 rounded-full border-[1.5px] border-texto-apagado" />
          <input
            id="busca-candidaturas"
            type="search"
            className="h-11 w-full rounded-full bg-superficie-cartao pr-4 pl-10 text-texto-principal outline-none texto-legenda placeholder:text-texto-apagado focus-visible:shadow-[0_0_0_2px_var(--marca-ciano-claro)]"
            placeholder="Empresa ou cargo"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </label>
        {visao === 'lista' && (
          <Seletor id="filtro-etapa" rotulo="Etapa" valor={etapa} aoMudar={(v) => filtrarEtapa(v as Etapa | 'todas')}>
            <option value="todas">Toda etapa</option>
            {ETAPAS.map((e) => (
              <option key={e} value={e}>
                {NOME_ETAPA[e]}
              </option>
            ))}
          </Seletor>
        )}
        <Seletor id="filtro-plataforma" rotulo="Plataforma" valor={plataforma} aoMudar={setPlataforma}>
          <option value="todas">Todo site</option>
          {PLATAFORMAS.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </Seletor>
        <span className="ml-auto text-texto-apagado tabular-nums texto-detalhe" aria-live="polite">
          {filtradas.length} {filtradas.length === 1 ? 'mostrada' : 'mostradas'}
        </span>
      </div>

      {filtradas.length === 0 ? (
        <div className="grid flex-1 place-content-center gap-2 rounded-cartao bg-superficie-cartao p-10 text-center mb-6">
          <p className="text-texto-principal titulo-card">Nada por aqui</p>
          <p className="text-texto-apagado texto-corpo">Tente outra palavra ou tire um filtro.</p>
        </div>
      ) : (
        <Suspense
          fallback={
            <p role="status" className="p-4 text-texto-apagado">
              Carregando candidaturas…
            </p>
          }
        >
          {/* O filtro recomeça cada coluna no primeiro lote, sem mexer na rolagem lateral. */}
          {visao === 'quadro' ? <Quadro filtro={`${termo}|${plataforma}`} candidaturas={filtradas} /> : <Lista candidaturas={filtradas} />}
        </Suspense>
      )}
    </div>
  )
}
