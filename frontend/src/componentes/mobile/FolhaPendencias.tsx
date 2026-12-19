import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'
import { LogoEmpresa } from '../Empresa'
import { plural } from '../resumo'
import { BotaoSeta } from '../ui/BotaoSeta'

/** Pendências no mobile (M12): as vagas que pararam no captcha, e o caminho para resolver na Fila. */
export function FolhaPendencias() {
  const pendencias = useLoja((s) => s.pendencias)
  const { fechar, verPendencias } = useTela()
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col px-4 pb-6">
      <h2 id="titulo-modal" className="font-titulo text-[36px] leading-tight font-medium text-texto-principal max-[359px]:text-[32px]">
        Precisa de você
      </h2>
      <p className="mt-1 text-texto-apagado texto-legenda">{plural(pendencias.length, 'vaga parou', 'vagas pararam')} no captcha</p>
      <ul className="mt-3.5 mb-3.5 grid gap-3.5">
        {pendencias.map((p) => (
          <li key={p.id} className="flex min-h-16 items-center gap-3">
            <LogoEmpresa nome={p.empresa} />
            <span className="min-w-0 flex-1">
              <b className="block text-texto-principal texto-corpo-forte">{p.empresa}</b>
              <span className="block text-texto-apagado texto-legenda">{p.cargo}</span>
            </span>
            <span className="text-texto-principal tabular-nums texto-rotulo">
              <span className="sr-only">Combina </span>
              {p.aderencia}/10
            </span>
          </li>
        ))}
      </ul>
      <BotaoSeta
        className="w-full"
        onClick={() => {
          fechar()
          verPendencias()
        }}
      >
        Resolver na fila
      </BotaoSeta>
    </div>
  )
}
