import { Command } from 'cmdk'
import { useEffect, useMemo, useState } from 'react'
import { Animado } from '@/componentes/icones/Animado'
import { SearchIcon } from '@/componentes/icones/search'
import { filtrar, normalizar } from '@/dominio/funil'
import { NOME_ETAPA } from '@/dominio/tipos'
import { abrirBusca, fecharBusca, irDaBusca, useBuscaAberta } from '@/estado/busca'
import { useLoja } from '@/estado/loja'
import type { Rota } from '@/estado/rota'
import { useTela } from '@/estado/tela'
import { TELAS } from '../Busca'
import { LogoEmpresa } from '../Empresa'
import { BotaoRedondo } from '../ui/BotaoRedondo'
import { useDialogoAberto } from '../ui/dialogoAberto'

const MAXIMO = 30
const RECENTES = 6
const TELAS_DO_MOBILE: [Rota, string][] = [...TELAS, ['dados', 'Seus dados']]
/** Os atalhos que aparecem enquanto nenhuma tela combina com a busca. */
const ATALHOS: Rota[] = ['agenda', 'analises', 'integracoes']

/** Busca em tela cheia do mobile (M13). */
export function BuscaCheia() {
  const aberta = useBuscaAberta()
  useEffect(() => {
    const atalho = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      if (useDialogoAberto.getState().dialogo) return
      abrirBusca()
    }
    addEventListener('keydown', atalho)
    return () => removeEventListener('keydown', atalho)
  }, [])
  return aberta ? <Painel /> : null
}

function Painel() {
  const candidaturas = useLoja((s) => s.candidaturas)
  const encontradas = useLoja((s) => s.encontradas)
  const demonstracao = useLoja((s) => s.demonstracao)
  const buscar = useLoja((s) => s.buscarCandidaturas)
  const abrir = useTela((s) => s.abrir)
  const [busca, setBusca] = useState('')
  const [origem] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))
  const termo = normalizar(busca.trim())
  useEffect(() => {
    if (demonstracao || !busca.trim()) return
    const pedido = new AbortController()
    const relogio = setTimeout(() => void buscar(busca.trim(), pedido.signal), 300)
    return () => {
      clearTimeout(relogio)
      pedido.abort()
    }
  }, [busca, demonstracao, buscar])
  const achadas = useMemo(() => {
    if (termo === '') return filtrar(candidaturas, { busca, etapa: 'todas', plataforma: 'todas' }).slice(0, RECENTES)
    const naTela = new Set(candidaturas.map((c) => c.id))
    const todas = [...candidaturas, ...encontradas.filter((c) => !naTela.has(c.id))]
    return filtrar(todas, { busca, etapa: 'todas', plataforma: 'todas' }).slice(0, MAXIMO)
  }, [candidaturas, encontradas, busca, termo])
  const combinam = termo === '' ? [] : TELAS_DO_MOBILE.filter(([, nome]) => normalizar(nome).includes(termo))
  const telas = combinam.length > 0 ? combinam : TELAS_DO_MOBILE.filter(([rota]) => ATALHOS.includes(rota))

  useEffect(
    () => () => {
      if (origem?.isConnected) origem.focus()
    },
    [origem],
  )

  return (
    <div role="dialog" aria-modal="true" aria-label="Busca" className="fixed inset-0 z-40 bg-superficie-fundo">
      <Command
        shouldFilter={false}
        loop
        label="Buscar empresa ou tela"
        className="mx-auto flex h-full max-w-[640px] flex-col px-4 pt-[calc(env(safe-area-inset-top)+12px)]"
        onKeyDown={(e) => {
          if (e.key === 'Escape') fecharBusca()
        }}
      >
        <div className="flex items-center gap-2.5">
          <BotaoRedondo acao="voltar" aria-label="Fechar a busca" onClick={fecharBusca} />
          <div className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-superficie-elevada px-4 focus-within:shadow-[0_0_0_2px_var(--marca-ciano-claro)]">
            <Animado icone={SearchIcon} className="size-4 text-texto-apagado" />
            <Command.Input
              autoFocus
              value={busca}
              onValueChange={setBusca}
              placeholder="Empresa, cargo ou tela"
              className="h-full min-w-0 flex-1 bg-transparent text-base text-texto-principal outline-none placeholder:text-texto-apagado"
            />
          </div>
        </div>
        <Command.List className="-mx-2 mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-[calc(env(safe-area-inset-bottom)+24px)]">
          {achadas.length === 0 && <p className="py-8 text-center text-texto-apagado texto-corpo">Nenhuma candidatura com esse nome.</p>}
          {achadas.length > 0 && (
            <Command.Group heading={termo === '' ? 'Últimas candidaturas' : 'Candidaturas'}>
              {achadas.map((c) => (
                <Command.Item
                  key={c.id}
                  value={c.id}
                  className="min-h-16!"
                  onSelect={() => {
                    fecharBusca()
                    // O item some junto com a busca: ao fechar o detalhe, o foco volta para quem abriu a busca.
                    abrir({ tipo: 'candidatura', id: c.id }, origem)
                  }}
                >
                  <LogoEmpresa nome={c.empresa} />
                  <span className="min-w-0 flex-1">
                    <b className="block text-texto-principal texto-corpo-forte">{c.empresa}</b>
                    <span className="block text-texto-apagado texto-legenda">
                      {c.cargo} · {NOME_ETAPA[c.etapa]}
                    </span>
                  </span>
                  <span className="text-texto-principal tabular-nums texto-rotulo">
                    <span className="sr-only">Nota </span>
                    {c.aderencia === null ? 'Sem avaliação' : `${c.aderencia}/10`}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
          <Command.Group heading="Telas">
            {telas.map(([rota, nome]) => (
              <Command.Item key={rota} value={`tela-${rota}`} onSelect={() => irDaBusca(rota)}>
                <span className="flex-1 text-texto-principal texto-corpo-medio">{nome}</span>
                <span aria-hidden className="text-texto-apagado texto-detalhe">
                  →
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command>
    </div>
  )
}
