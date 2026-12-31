import * as m from 'motion/react-m'
import { useMemo } from 'react'
import { TEXTO_INDISPONIVEL } from '@/config'
import { contemPalavra, texParaTexto } from '@/dominio/ats'
import { normalizar } from '@/dominio/funil'
import { ETAPAS, NOME_ETAPA } from '@/dominio/tipos'
import { enderecoDaVaga } from '@/dominio/vaga'
import { useDesktop } from '@/estado/largura'
import { acharCandidatura, useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'
import { cn } from '@/lib/cn'
import { dataCurta, haQuanto, hora } from '@/lib/datas'
import { Avatar } from './ui/Avatar'
import { Botao } from './ui/Botao'
import { BotaoRedondo } from './ui/BotaoRedondo'
import { LinkBotaoSeta } from './ui/BotaoSeta'
import { AreaTexto } from './ui/Campo'
import { Chip } from './ui/Chip'
import { COR_DA_ETAPA, FUNDO_DA_ETAPA, PONTO_DA_ETAPA } from './ui/Etapa'

/** Detalhe da candidatura: um painel no desktop (D03) e uma tela cheia no mobile (M07). */
export function DetalheCandidatura({ id }: { id: string }) {
  const candidatura = useLoja((s) => acharCandidatura(s, id))
  const entrevista = useLoja((s) => s.entrevistas.find((e) => e.candidaturaId === id))
  const tex = useLoja((s) => s.perfil.tex)
  const demonstracao = useLoja((s) => s.demonstracao)
  const movendo = useLoja((s) => s.movendo.includes(id))
  const { mover, anotar, arquivar } = useLoja.getState()
  const fechar = useTela((s) => s.fechar)
  const desktop = useDesktop()
  const curriculo = useMemo(() => normalizar(texParaTexto(tex)), [tex])
  if (!candidatura)
    return (
      <section className="grid gap-3 p-6">
        <h2 id="titulo-modal" className="text-texto-principal titulo-card">
          Candidatura fora desta página
        </h2>
        <Botao tipo="fantasma" onClick={fechar}>
          Fechar
        </Botao>
      </section>
    )
  const { empresa, cargo, plataforma, etapa, aderencia, salario, palavras, historico, peloRobo, notas } = candidatura
  const guardar = () => {
    arquivar([id])
    fechar()
  }

  return (
    <div className="flex min-h-full flex-col gap-6 lg:p-10 max-lg:mx-auto max-lg:w-full max-lg:max-w-[640px] max-lg:gap-5 max-lg:px-4 max-lg:pt-3 max-lg:pb-0">
      {!desktop && <BotaoRedondo acao="voltar" aria-label="Voltar" onClick={fechar} className="-mb-1" />}
      <header className="flex items-start gap-5 max-lg:items-center max-lg:gap-4">
        <Avatar nome={empresa} tamanho="g" />
        <div className="min-w-0 flex-1">
          <h2
            id="titulo-modal"
            className="truncate font-titulo text-[44px] leading-tight font-medium tracking-[-1px] text-texto-principal max-lg:text-[36px] max-lg:tracking-normal"
          >
            {empresa}
          </h2>
          <p className="text-texto-apagado texto-corpo">
            {cargo} · {plataforma}
          </p>
        </div>
        {desktop && <BotaoRedondo acao="fechar" aria-label="Fechar" onClick={fechar} />}
      </header>

      {!demonstracao && (
        <p role="note" className="rounded-bloco bg-superficie-elevada p-3 text-texto-principal texto-legenda">
          Notas e arquivamento: {TEXTO_INDISPONIVEL.toLowerCase()}.
        </p>
      )}

      <div
        role="radiogroup"
        aria-label="Etapa"
        className="flex shrink-0 gap-1 self-start overflow-x-auto rounded-full bg-superficie-elevada p-1 max-lg:max-w-full max-lg:[scrollbar-width:none] max-sm:self-stretch"
      >
        {ETAPAS.map((opcao) => {
          const ativa = opcao === etapa
          return (
            <button
              key={opcao}
              type="button"
              role="radio"
              aria-checked={ativa}
              // Com disabled, quem usa o teclado perderia o foco. A loja já recusa o segundo pedido.
              aria-disabled={movendo}
              onClick={() => mover(id, opcao)}
              className={cn(
                'relative h-9 rounded-full px-4 whitespace-nowrap transition-colors texto-botao',
                ativa ? 'text-texto-sobre-cor' : 'text-texto-apagado hover:text-texto-principal',
              )}
            >
              {ativa && (
                <m.span
                  layoutId="etapa-ativa"
                  className="absolute inset-0 rounded-full"
                  style={{ background: desktop ? COR_DA_ETAPA[etapa] : FUNDO_DA_ETAPA[etapa] }}
                />
              )}
              <span className="relative">{NOME_ETAPA[opcao]}</span>
            </button>
          )
        })}
      </div>

      <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <section>
          <dl className="mb-7 grid grid-cols-2 gap-x-4 gap-y-4 max-lg:mb-5 max-lg:rounded-[20px] max-lg:bg-superficie-cartao max-lg:p-[18px]">
            {[
              ['Plataforma', plataforma],
              ['Salário', salario ?? 'Não informado'],
              ['Combina com você', aderencia === null ? 'Sem avaliação' : `${aderencia} de 10`],
              ['Quem enviou', peloRobo ? 'Robô' : 'Você'],
            ].map(([nome, valor]) => (
              <div key={nome}>
                <dt className="text-texto-apagado texto-detalhe">{nome}</dt>
                <dd className="text-texto-principal texto-rotulo">{valor}</dd>
              </div>
            ))}
          </dl>
          {palavras.length > 0 && (
            <>
              <h3 className="text-texto-principal texto-corpo-forte">O que a vaga pede</h3>
              <p className="mt-1 mb-3 text-texto-apagado texto-detalhe">Comparado com o currículo do seu perfil.</p>
              <ul className="flex flex-wrap items-center gap-2">
                {palavras.map((palavra) => {
                  const tem = contemPalavra(curriculo, palavra)
                  return (
                    <li key={palavra}>
                      <Chip tipo={tem ? 'sucesso' : desktop ? 'neutro' : 'alerta'} className="gap-1.5">
                        <span aria-hidden>{tem ? '✓' : '✕'}</span>
                        <span className="sr-only">{tem ? 'Você tem: ' : 'Falta: '}</span>
                        {palavra}
                      </Chip>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </section>

        <section>
          <h3 className="mb-4 text-texto-principal texto-corpo-forte">Linha do tempo</h3>
          <ol>
            {entrevista && (
              <li className="relative pb-5 pl-7">
                <span aria-hidden className="absolute top-1.5 left-0 size-2.5 rounded-full" style={{ background: PONTO_DA_ETAPA[etapa] }} />
                <span aria-hidden className="absolute top-5 bottom-0 left-[4px] w-0.5 bg-superficie-divisor" />
                <p className="text-texto-principal texto-rotulo">{entrevista.titulo}</p>
                <p className="text-texto-apagado texto-detalhe">
                  {dataCurta(entrevista.inicio)}, às {hora(entrevista.inicio)}
                </p>
              </li>
            )}
            {historico.toReversed().map((passo, i) => (
              <m.li
                key={`${passo.etapa}${passo.em}`}
                layout
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.05 }}
                className="relative pb-5 pl-7 last:pb-0"
              >
                <span aria-hidden className="absolute top-1.5 left-0 size-2.5 rounded-full" style={{ background: PONTO_DA_ETAPA[passo.etapa] }} />
                {i < historico.length - 1 && <span aria-hidden className="absolute top-5 bottom-0 left-[4px] w-0.5 bg-superficie-divisor" />}
                <p className="text-texto-principal texto-rotulo">
                  {i === historico.length - 1 ? `Enviada ${peloRobo ? 'pelo robô' : 'por você'}` : `Passou para ${NOME_ETAPA[passo.etapa]}`}
                </p>
                <p className="text-texto-apagado texto-detalhe">
                  {dataCurta(passo.em)}, {haQuanto(passo.em)}
                </p>
              </m.li>
            ))}
          </ol>
        </section>
      </div>

      <AreaTexto
        id="notas"
        rotulo="Suas notas"
        value={notas}
        disabled={!demonstracao}
        onChange={(e) => anotar(id, e.target.value)}
        rows={3}
        placeholder="Com quem falou, o que perguntar, o que combinou"
      />

      {desktop ? (
        <footer className="mt-auto flex items-center justify-between gap-3">
          <Botao tipo="fantasma" disabled={!demonstracao} onClick={guardar}>
            Arquivar
          </Botao>
        </footer>
      ) : (
        <footer className="sticky bottom-0 -mx-4 mt-auto flex items-center gap-2 bg-superficie-fundo px-4 pt-4 pb-[max(24px,env(safe-area-inset-bottom))]">
          <Botao tipo="escuro" tamanho="g" disabled={!demonstracao} onClick={guardar} className="max-[359px]:px-4">
            Arquivar
          </Botao>
          <LinkBotaoSeta
            tipo="primario"
            href={enderecoDaVaga(candidatura)}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 flex-1 whitespace-nowrap max-[359px]:gap-1 max-[359px]:pl-4"
          >
            Buscar a vaga
          </LinkBotaoSeta>
        </footer>
      )}
    </div>
  )
}
