import {
  type Active,
  type Announcements,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  MouseSensor,
  type CollisionDetection,
  type DropAnimation,
  defaultDropAnimationSideEffects,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { type KeyboardEvent, memo, type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { agruparPorEtapa } from '@/dominio/funil'
import { type Candidatura, ETAPAS, ETAPAS_FUNIL, type Etapa, NOME_ETAPA } from '@/dominio/tipos'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'
import { cn } from '@/lib/cn'
import { haQuanto } from '@/lib/datas'
import { Chip } from './ui/Chip'
import { FUNDO_DA_ETAPA, PONTO_DA_ETAPA } from './ui/Etapa'

/** Altura do cartão (128) mais o vão até o próximo (8). */
const ALTURA_CARTAO = 136
const LOTE = 20
const PASSOS = ETAPAS_FUNIL.length

/** Só vale a coluna embaixo do ponteiro: soltar no vão cancela. */
const acharColuna: CollisionDetection = pointerWithin

/** A queda do dnd-kit (250 ms, ease), que também endireita o cartão: a rotação e o zoom ficam no de dentro e, sem isto, ele chegaria torto. */
const QUEDA: DropAnimation = {
  sideEffects(args) {
    args.dragOverlay.node.querySelector('[data-inclinado]')?.animate({ transform: 'none' }, { duration: 250, easing: 'ease', fill: 'forwards' })
    return defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } })(args)
  },
}

const empresa = (active: Active) => (active.data.current as Candidatura).empresa
const nomeDa = (id: string | number) => NOME_ETAPA[id as Etapa]

/** O que o leitor de tela fala durante o arraste. */
const ANUNCIOS: Announcements = {
  onDragStart: ({ active }) => `${empresa(active)} pega.`,
  onDragOver: ({ active, over }) => (over ? `${empresa(active)} sobre ${nomeDa(over.id)}.` : `${empresa(active)} fora das etapas.`),
  onDragEnd: ({ active, over }) => (over ? `${empresa(active)} solta em ${nomeDa(over.id)}.` : `${empresa(active)} voltou para o lugar.`),
  onDragCancel: ({ active }) => `${empresa(active)} voltou para o lugar.`,
}

const INSTRUCOES = { draggable: 'Aperte Espaço para pegar. Use as setas esquerda e direita. Espaço ou Enter solta; Esc cancela.' }

type MovimentoTeclado = { candidatura: Candidatura; destino: Etapa }
type AoTeclar = (event: KeyboardEvent<HTMLButtonElement>, candidatura: Candidatura) => void

function Miolo({ candidatura: c }: { candidatura: Candidatura }) {
  const passo = (ETAPAS_FUNIL as readonly Etapa[]).indexOf(c.etapa) + 1
  return (
    <>
      <span className="block truncate texto-detalhe">{c.empresa}</span>
      <b className="mt-0.5 block truncate texto-corpo-forte">{c.cargo}</b>
      <span className="block truncate text-texto-sobre-cor-suave texto-legenda">{c.salario ?? 'Salário não informado'}</span>
      <span className="mt-auto flex items-center justify-between gap-1 whitespace-nowrap">
        <span className="rounded-full bg-texto-sobre-cor px-1.5 py-0.5 text-neutro-branco tabular-nums texto-micro-forte">
          {c.aderencia === null ? 'Sem avaliação' : `Nota ${c.aderencia}/10`}
        </span>
        <span className="truncate tabular-nums texto-micro">{passo > 0 ? `${passo} de ${PASSOS}` : 'Fim'}</span>
      </span>
      <span className="mt-1.5 block truncate texto-detalhe">
        {c.plataforma} · {haQuanto(c.atualizadaEm)}
      </span>
    </>
  )
}

const CLASSE_CARTAO = 'flex h-32 w-full flex-col rounded-[18px] px-2.5 py-3 text-left text-texto-sobre-cor'

const Cartao = memo(function Cartao({ candidatura, pego, aoTeclar }: { candidatura: Candidatura; pego: boolean; aoTeclar: AoTeclar }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: candidatura.id, data: candidatura })
  const abrir = useTela((s) => s.abrir)
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      data-candidatura={candidatura.id}
      aria-pressed={pego || attributes['aria-pressed']}
      aria-roledescription="cartão que arrasta"
      aria-label={`${candidatura.empresa}, ${candidatura.cargo}, ${candidatura.aderencia === null ? 'sem avaliação' : `nota ${candidatura.aderencia} de 10`}`}
      onKeyDown={(event) => aoTeclar(event, candidatura)}
      onClick={(e) => abrir({ tipo: 'candidatura', id: candidatura.id }, e.currentTarget)}
      className={cn(CLASSE_CARTAO, 'transition-[filter] hover:brightness-[1.04]', (isDragging || pego) && 'opacity-30')}
      style={{ background: FUNDO_DA_ETAPA[candidatura.etapa] }}
    >
      <Miolo candidatura={candidatura} />
    </button>
  )
})

function Coluna({
  etapa,
  candidaturas,
  teclado,
  aoTeclar,
}: {
  etapa: Etapa
  candidaturas: Candidatura[]
  teclado: MovimentoTeclado | null
  aoTeclar: AoTeclar
}) {
  const rolagem = useRef<HTMLDivElement>(null)
  const lista = useRef<HTMLUListElement>(null)
  const [limite, setLimite] = useState(LOTE)
  const restantes = candidaturas.length - limite
  const { setNodeRef, isOver, active } = useDroppable({ id: etapa, data: { rolagem } })
  const chegando = isOver && (active?.data.current as Candidatura | undefined)?.etapa !== etapa
  const destinoTeclado = teclado?.destino === etapa
  const compensada = useRef<string | null>(null)

  // Com a coluna rolada, o espaço de chegada no topo empurraria os cartões visíveis: a rolagem compensa para nada pular.
  useLayoutEffect(() => {
    const lista = rolagem.current
    if (!lista) return
    if (chegando && active && compensada.current === null && lista.scrollTop > 0) {
      lista.scrollTop += ALTURA_CARTAO
      compensada.current = String(active.id)
    } else if (!chegando && compensada.current !== null) {
      // Se o cartão caiu aqui, ele ocupa o lugar do espaço e a rolagem fica como está.
      const caiuAqui = candidaturas.some((c) => c.id === compensada.current)
      if (!caiuAqui) lista.scrollTop -= ALTURA_CARTAO
      compensada.current = null
    }
  }, [chegando, active, candidaturas])

  const verMais = () => {
    flushSync(() => setLimite(limite + LOTE))
    // O botão desce ou some: o foco segue para o primeiro cartão novo, para o teclado não perder o lugar.
    lista.current?.children[limite]?.querySelector('button')?.focus()
  }

  return (
    <section
      ref={setNodeRef}
      data-etapa={etapa}
      aria-label={NOME_ETAPA[etapa]}
      className={cn(
        'flex w-full shrink-0 snap-start snap-always flex-col overflow-hidden rounded-cartao bg-superficie-cartao transition-shadow sm:w-auto sm:min-w-[150px] sm:flex-1',
        (isOver || destinoTeclado) && 'shadow-[inset_0_0_0_3px_var(--marca-amarelo)]',
      )}
    >
      <h2 className="flex items-center gap-1.5 px-3 pt-3.5 pb-2.5 text-texto-principal texto-rotulo">
        <span className="size-2 shrink-0 rounded-full" style={{ background: PONTO_DA_ETAPA[etapa] }} aria-hidden />
        <span className="truncate">{NOME_ETAPA[etapa]}</span>
        <m.span key={candidaturas.length} initial={{ scale: 1.3 }} animate={{ scale: 1 }}>
          <Chip tipo="contador">{candidaturas.length}</Chip>
        </m.span>
      </h2>
      {destinoTeclado && (
        <div aria-hidden className="mx-1.5 mb-2">
          <div className={cn(CLASSE_CARTAO, 'sombra-flutuante')} style={{ background: FUNDO_DA_ETAPA[etapa] }}>
            <Miolo candidatura={teclado.candidatura} />
          </div>
        </div>
      )}
      {/* Sem a âncora de rolagem do navegador: ela somaria com a compensação feita acima. */}
      <div ref={rolagem} className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-1.5 pb-1.5 [overflow-anchor:none]">
        {chegando && <div aria-hidden className="mb-2 h-32 rounded-[18px] opacity-40" style={{ background: FUNDO_DA_ETAPA[etapa] }} />}
        {candidaturas.length === 0 && !chegando && <p className="px-4 py-8 text-center text-texto-apagado texto-legenda">Arraste um cartão para cá</p>}
        <ul ref={lista} className="flex flex-col gap-2">
          {candidaturas.slice(0, limite).map((c) => (
            <li key={c.id}>
              <Cartao candidatura={c} pego={teclado?.candidatura.id === c.id} aoTeclar={aoTeclar} />
            </li>
          ))}
        </ul>
        {restantes > 0 && (
          <button
            type="button"
            onClick={verMais}
            className="mt-2 min-h-11 w-full rounded-[18px] bg-superficie-elevada px-2 py-2 text-texto-principal tabular-nums transition-[filter] texto-detalhe-forte hover:brightness-95"
          >
            Ver mais ({restantes} restantes)
          </button>
        )}
      </div>
    </section>
  )
}

export default function Quadro({ candidaturas, filtro = '' }: { candidaturas: Candidatura[]; filtro?: string }) {
  const mover = useLoja((s) => s.mover)
  const [arrastada, setArrastada] = useState<Candidatura | null>(null)
  const [quedaAnimada, setQuedaAnimada] = useState(true)
  const [teclado, setTeclado] = useState<MovimentoTeclado | null>(null)
  const [anuncio, setAnuncio] = useState('')
  const menosMovimento = useReducedMotion()
  const quadro = useRef<HTMLDivElement>(null)
  const foco = useRef<string | null>(null)
  // Mais recente primeiro: o cartão movido cai no topo da coluna, onde aparece o espaço de chegada.
  const grupos = useMemo(() => agruparPorEtapa(candidaturas.toSorted((a, b) => b.atualizadaEm - a.atualizadaEm)), [candidaturas])
  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
  )

  useLayoutEffect(() => {
    if (teclado) {
      quadro.current?.querySelector(`[data-etapa="${teclado.destino}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    } else if (foco.current !== null) {
      const cartoes = quadro.current?.querySelectorAll<HTMLButtonElement>('button[data-candidatura]')
      const cartao = Array.from(cartoes ?? []).find((item) => item.dataset.candidatura === foco.current)
      foco.current = null
      cartao?.focus()
      cartao?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    }
  }, [teclado, grupos])

  const aoTeclar: AoTeclar = (event, candidatura) => {
    if (arrastada) return
    if (!teclado) {
      if (event.code !== 'Space' || event.repeat) return
      event.preventDefault()
      setTeclado({ candidatura, destino: candidatura.etapa })
      setAnuncio(`${candidatura.empresa} pega.`)
      return
    }
    if (teclado.candidatura.id !== candidatura.id) return

    const { code } = event
    if (code === 'Escape' || code === 'Tab' || code === 'Space' || code === 'Enter') {
      if (code !== 'Tab') event.preventDefault()
      if (event.repeat) return
      const confirmou = code === 'Space' || code === 'Enter'
      if (code !== 'Tab') foco.current = candidatura.id
      setTeclado(null)
      setAnuncio(confirmou ? `${candidatura.empresa} solta em ${NOME_ETAPA[teclado.destino]}.` : `${candidatura.empresa} voltou para o lugar.`)
      if (confirmou && candidatura.etapa !== teclado.destino) mover(candidatura.id, teclado.destino)
      return
    }

    if (!code.startsWith('Arrow')) return
    event.preventDefault()
    if (code !== 'ArrowLeft' && code !== 'ArrowRight') return
    const indice = ETAPAS.indexOf(teclado.destino) + (code === 'ArrowRight' ? 1 : -1)
    const destino = ETAPAS[indice]
    if (!destino) return
    setTeclado({ candidatura, destino })
    setAnuncio(`${candidatura.empresa} sobre ${NOME_ETAPA[destino]}.`)
  }
  const soltar = ({ active, over }: DragEndEvent) => {
    setArrastada(null)
    // Numa coluna rolada o topo está fora da vista; animar até lá faria o dnd-kit rolar a coluna.
    const rolagem = over?.data.current?.rolagem as RefObject<HTMLDivElement | null> | undefined
    setQuedaAnimada(!rolagem?.current?.scrollTop)
    const destino = ETAPAS.find((etapa) => etapa === over?.id)
    if (destino) mover(String(active.id), destino)
  }
  return (
    <DndContext
      sensors={sensores}
      collisionDetection={acharColuna}
      accessibility={{ announcements: ANUNCIOS, screenReaderInstructions: INSTRUCOES }}
      autoScroll={{ canScroll: (elemento) => elemento === quadro.current }}
      onDragStart={({ active }) => {
        setTeclado(null)
        setQuedaAnimada(true)
        setArrastada(candidaturas.find((c) => c.id === active.id) ?? null)
      }}
      onDragCancel={() => setArrastada(null)}
      onDragEnd={soltar}
    >
      <div
        ref={quadro}
        role="group"
        aria-label="Quadro de candidaturas"
        onBlur={(event) => {
          if (teclado && event.target instanceof HTMLButtonElement && event.target.dataset.candidatura === teclado.candidatura.id) {
            setTeclado(null)
            setAnuncio(`${teclado.candidatura.empresa} voltou para o lugar.`)
          }
        }}
        className={cn(
          '-mx-4 flex min-h-0 flex-1 scroll-px-4 gap-2 overflow-x-auto px-4 pb-4 max-sm:gap-8 lg:-mx-8 lg:px-8',
          // No celular, uma coluna por vez. Durante o arraste o encaixe sai, senão ele briga com a rolagem automática.
          !arrastada && !teclado && 'max-sm:snap-x max-sm:snap-mandatory',
        )}
      >
        {ETAPAS.map((etapa) => (
          <Coluna key={`${etapa}|${filtro}`} etapa={etapa} candidaturas={grupos[etapa]} teclado={teclado} aoTeclar={aoTeclar} />
        ))}
      </div>
      <p role="status" aria-label="Movimento pelo teclado" className="sr-only">
        {anuncio}
      </p>
      {/* Ao soltar, o cartão anima até a posição nova; ao cancelar, volta para a origem. */}
      <DragOverlay dropAnimation={menosMovimento || !quedaAnimada ? null : QUEDA}>
        {arrastada && (
          // O dnd-kit mede este invólucro para saber onde pousar; a inclinação fica no filho para não distorcer a medida.
          <div>
            <m.div
              data-inclinado
              initial={{ rotate: 0, scale: 1 }}
              animate={{ rotate: 3, scale: 1.04 }}
              className={cn(CLASSE_CARTAO, 'cursor-grabbing sombra-flutuante')}
              style={{ background: FUNDO_DA_ETAPA[arrastada.etapa] }}
            >
              <Miolo candidatura={arrastada} />
            </m.div>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}
