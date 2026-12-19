import {
  type Active,
  type Announcements,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  type CollisionDetection,
  type DropAnimation,
  defaultDropAnimationSideEffects,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { memo, type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { agruparPorEtapa } from '@/dominio/funil'
import { type Candidatura, ETAPAS, ETAPAS_FUNIL, type Etapa, NOME_ETAPA } from '@/dominio/tipos'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'
import { cn } from '@/lib/cn'
import { haQuanto } from '@/lib/datas'
import { Chip } from './ui/Chip'
import { COR_DA_ETAPA, FUNDO_CARTAO } from './ui/Etapa'

const ALTURA_CARTAO = 206
const PASSOS = ETAPAS_FUNIL.length

/** Com ponteiro, só vale a coluna embaixo dele: soltar no vão cancela. O teclado não tem ponteiro e usa a área do cartão. */
const acharColuna: CollisionDetection = (args) => (args.pointerCoordinates ? pointerWithin(args) : rectIntersection(args))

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

const INSTRUCOES = { draggable: 'Para mudar de etapa, aperte Espaço, use as setas e aperte Espaço de novo. Esc cancela.' }

function Miolo({ candidatura: c }: { candidatura: Candidatura }) {
  const passo = (ETAPAS_FUNIL as readonly Etapa[]).indexOf(c.etapa) + 1
  return (
    <>
      <span className="flex items-center justify-between texto-detalhe">
        <span className="truncate">{c.empresa}</span>
        <SetaPequena />
      </span>
      <b className="mt-2.5 block truncate texto-corpo-forte">{c.cargo}</b>
      <span className="block truncate text-texto-sobre-cor-suave texto-legenda">{c.salario ?? 'Salário não informado'}</span>
      <span className="mt-3 flex items-center justify-between">
        <span className="rounded-full bg-texto-sobre-cor px-2.5 py-1 text-neutro-branco tabular-nums texto-detalhe-forte">Nota {c.aderencia}/10</span>
        <span className="tabular-nums texto-detalhe">{passo > 0 ? `${passo} de ${PASSOS}` : 'Encerrada'}</span>
      </span>
      <span aria-hidden className="mt-3 block h-1 overflow-hidden rounded-full bg-neutro-branco/70">
        <span className="block h-full rounded-full bg-texto-sobre-cor" style={{ width: `${(Math.max(passo, 1) / PASSOS) * 100}%` }} />
      </span>
      <span className="mt-auto flex items-center justify-between gap-2 pt-3 texto-detalhe">
        <span className="truncate">
          {c.plataforma} · {haQuanto(c.atualizadaEm)}
        </span>
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-texto-sobre-cor text-neutro-branco texto-micro-forte">
          {c.empresa.charAt(0).toUpperCase()}
        </span>
      </span>
    </>
  )
}

function SetaPequena() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 11 11 5M6 5h5v5" />
    </svg>
  )
}

const CLASSE_CARTAO = 'flex h-[196px] w-full flex-col rounded-[20px] p-4 text-left text-texto-sobre-cor'

const Cartao = memo(function Cartao({ candidatura }: { candidatura: Candidatura }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: candidatura.id, data: candidatura })
  const abrir = useTela((s) => s.abrir)
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-roledescription="cartão que arrasta"
      aria-label={`${candidatura.empresa}, ${candidatura.cargo}, nota ${candidatura.aderencia} de 10`}
      onClick={(e) => abrir({ tipo: 'candidatura', id: candidatura.id }, e.currentTarget)}
      className={cn(CLASSE_CARTAO, 'transition-[filter] hover:brightness-[1.04]', isDragging && 'opacity-30')}
      style={{ background: FUNDO_CARTAO[candidatura.etapa] }}
    >
      <Miolo candidatura={candidatura} />
    </button>
  )
})

function Coluna({ etapa, candidaturas }: { etapa: Etapa; candidaturas: Candidatura[] }) {
  const rolagem = useRef<HTMLDivElement>(null)
  const { setNodeRef, isOver, active } = useDroppable({ id: etapa, data: { rolagem } })
  const chegando = isOver && (active?.data.current as Candidatura | undefined)?.etapa !== etapa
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

  const virtual = useVirtualizer({
    count: candidaturas.length,
    getScrollElement: () => rolagem.current,
    estimateSize: () => ALTURA_CARTAO,
    overscan: 3,
    getItemKey: (i) => candidaturas[i].id,
  })
  return (
    <section
      ref={setNodeRef}
      aria-label={NOME_ETAPA[etapa]}
      className={cn(
        'flex w-[268px] shrink-0 flex-col rounded-cartao bg-superficie-cartao transition-shadow',
        isOver && 'shadow-[inset_0_0_0_3px_var(--marca-amarelo)]',
      )}
    >
      <h2 className="flex items-center gap-2 px-[18px] pt-4 pb-3 text-texto-principal texto-rotulo">
        <span className="size-2 rounded-full" style={{ background: COR_DA_ETAPA[etapa] }} aria-hidden />
        {NOME_ETAPA[etapa]}
        <m.span key={candidaturas.length} initial={{ scale: 1.3 }} animate={{ scale: 1 }}>
          <Chip tipo="contador">{candidaturas.length}</Chip>
        </m.span>
      </h2>
      <div ref={rolagem} className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {chegando && <div aria-hidden className="mb-2.5 h-[196px] rounded-[20px] opacity-40" style={{ background: FUNDO_CARTAO[etapa] }} />}
        {candidaturas.length === 0 && !chegando && <p className="px-4 py-8 text-center text-texto-apagado texto-legenda">Arraste um cartão para cá</p>}
        <ul className="relative" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((item) => (
            <li key={item.key} className="absolute inset-x-0 top-0" style={{ transform: `translateY(${item.start}px)` }}>
              <Cartao candidatura={candidaturas[item.index]} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export default function Quadro({ candidaturas }: { candidaturas: Candidatura[] }) {
  const mover = useLoja((s) => s.mover)
  const [arrastada, setArrastada] = useState<Candidatura | null>(null)
  const [quedaAnimada, setQuedaAnimada] = useState(true)
  const menosMovimento = useReducedMotion()
  const quadro = useRef<HTMLDivElement>(null)
  // Mais recente primeiro: o cartão movido cai no topo da coluna, onde aparece o espaço de chegada.
  const grupos = useMemo(() => agruparPorEtapa(candidaturas.toSorted((a, b) => b.atualizadaEm - a.atualizadaEm)), [candidaturas])
  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }),
  )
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
        setQuedaAnimada(true)
        setArrastada(candidaturas.find((c) => c.id === active.id) ?? null)
      }}
      onDragCancel={() => setArrastada(null)}
      onDragEnd={soltar}
    >
      <div ref={quadro} className="-mx-4 flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 pb-6 lg:-mx-8 lg:px-8">
        {ETAPAS.map((etapa) => (
          <Coluna key={etapa} etapa={etapa} candidaturas={grupos[etapa]} />
        ))}
      </div>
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
              style={{ background: FUNDO_CARTAO[arrastada.etapa] }}
            >
              <Miolo candidatura={arrastada} />
            </m.div>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}
