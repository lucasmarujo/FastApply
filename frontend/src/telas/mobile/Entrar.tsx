import { Marca } from '@/componentes/Marca'
import { BotaoSeta, LinkBotaoSeta } from '@/componentes/ui/BotaoSeta'
import { ENDERECO_DE_ENTRADA, useSessao } from '@/estado/sessao'
import { useMotivo, VANTAGENS } from '../Entrar'

/** Entrar no mobile (M06): a apresentação em cima e a entrada pelo Discord embaixo, ao alcance do polegar. */
export default function Entrar() {
  const erro = useSessao((s) => s.situacao === 'erro')
  const carregar = useSessao((s) => s.carregar)
  const motivo = useMotivo()
  return (
    <main className="h-full overflow-y-auto bg-superficie-fundo">
      <div className="mx-auto flex min-h-full max-w-[640px] flex-col px-4 pt-[calc(env(safe-area-inset-top)+52px)] pb-[max(38px,env(safe-area-inset-bottom))] max-[359px]:pt-[calc(env(safe-area-inset-top)+24px)] max-[359px]:pb-[max(20px,env(safe-area-inset-bottom))]">
        <Marca className="size-[88px] rounded-[24px] [&>svg]:w-14" />
        <h1 className="mt-11 text-texto-principal titulo-destaque max-[359px]:mt-8 max-[359px]:text-[30px]">
          Suas candidaturas <span className="block text-marca-ciano-claro">no piloto automático.</span>
        </h1>
        <p className="mt-3 text-texto-apagado texto-corpo">O robô envia, você só aparece nas entrevistas.</p>
        <ul className="mt-11 mb-8 grid gap-4 max-[359px]:mt-8">
          {VANTAGENS.map((item) => (
            <li key={item} className="flex items-center gap-3 text-texto-principal texto-legenda">
              <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-marca-ciano-chip text-marca-ciano-claro texto-botao">
                ✓
              </span>
              {item}
            </li>
          ))}
        </ul>
        <section aria-label="Entrar" className="mt-auto flex flex-col">
          {(erro || motivo) && (
            <p role="alert" className="mb-3 rounded-bloco bg-superficie-cartao p-4 text-texto-principal texto-legenda">
              {erro ? 'Não deu para falar com o servidor.' : motivo}
            </p>
          )}
          {erro ? (
            <BotaoSeta tipo="primario" className="w-full" onClick={() => void carregar()}>
              Tentar de novo
            </BotaoSeta>
          ) : (
            <LinkBotaoSeta tipo="primario" href={ENDERECO_DE_ENTRADA} className="w-full">
              Entrar com Discord
            </LinkBotaoSeta>
          )}
          <p className="mt-3.5 text-center text-texto-apagado texto-detalhe">Só para membros da comunidade Acelera Dev no Discord.</p>
          <p className="mt-3 text-center text-texto-fraco texto-detalhe">Código aberto, licença MIT.</p>
        </section>
      </div>
    </main>
  )
}
