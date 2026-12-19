import * as m from 'motion/react-m'
import { Cabecalho } from '@/componentes/mobile/Pagina'
import { SUGESTOES } from '@/dominio/mentor'
import type { Recado } from '@/estado/loja'
import { cn } from '@/lib/cn'
import { TAMANHO_MAXIMO, useConversa } from '../Mentor'

/** Mentor IA no mobile (M08): a conversa direto no fundo, as sugestões numa linha e o campo embaixo. */
export default function Mentor() {
  const { recados, texto, setTexto, pensando, perguntar, conversa } = useConversa()
  return (
    <div className="mx-auto flex h-full max-w-[640px] flex-col px-4 pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <Cabecalho titulo="Mentor IA" resumo="Versão de teste, com respostas prontas" voltar />
      <p className="sr-only" role="status">
        {pensando ? 'Comparando com suas vagas' : ''}
      </p>
      <div ref={conversa} role="log" aria-label="Conversa" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-3">
        <Balao de="mentor">Posso falar dos seus gaps, da nota de ATS ou do que estudar primeiro.</Balao>
        {recados.map((r) => (
          <Balao key={r.id} de={r.de}>
            {r.texto}
          </Balao>
        ))}
        {pensando && (
          <div aria-hidden className="flex shrink-0 gap-1.5 self-start rounded-[22px] bg-marca-violeta-fundo px-4 py-5">
            {[0, 1, 2].map((i) => (
              <m.span
                key={i}
                className="size-2 rounded-full bg-marca-violeta"
                animate={{ y: [0, -5, 0] }}
                transition={{ duration: 0.7, repeat: Number.POSITIVE_INFINITY, delay: i * 0.12 }}
              />
            ))}
          </div>
        )}
      </div>
      <div role="group" aria-label="Sugestões" className="-mx-4 flex shrink-0 gap-2 overflow-x-auto px-4 pb-4 [scrollbar-width:none]">
        {SUGESTOES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => perguntar(s)}
            className="h-[34px] shrink-0 rounded-full bg-superficie-elevada px-4 whitespace-nowrap text-texto-principal texto-botao"
          >
            {s}
          </button>
        ))}
      </div>
      <form
        className="relative shrink-0"
        onSubmit={(e) => {
          e.preventDefault()
          perguntar(texto)
        }}
      >
        <label htmlFor="pergunta" className="sr-only">
          Sua pergunta
        </label>
        <input
          id="pergunta"
          autoComplete="off"
          maxLength={TAMANHO_MAXIMO}
          className="h-[60px] w-full rounded-full bg-superficie-cartao pr-16 pl-5 text-base text-texto-principal outline-none placeholder:text-texto-apagado focus-visible:shadow-[inset_0_0_0_2px_var(--marca-ciano-claro)]"
          placeholder="Pergunte sobre seus gaps"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <button
          type="submit"
          aria-label="Enviar pergunta"
          disabled={texto.trim() === '' || pensando}
          className="absolute top-2 right-2 grid size-11 place-items-center rounded-full bg-marca-amarelo text-lg font-semibold text-texto-sobre-cor disabled:opacity-40"
        >
          <span aria-hidden>↑</span>
        </button>
      </form>
    </div>
  )
}

function Balao({ de, children }: { de: Recado['de']; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        'max-w-[78%] shrink-0 rounded-[22px] px-4 py-3.5 break-words whitespace-pre-line texto-corpo',
        de === 'pessoa' ? 'self-end bg-marca-ciano text-texto-sobre-cor' : 'self-start bg-marca-violeta-fundo text-texto-principal',
      )}
    >
      <span className="sr-only">{de === 'pessoa' ? 'Você: ' : 'Mentor: '}</span>
      {children}
    </p>
  )
}
