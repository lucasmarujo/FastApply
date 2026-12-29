import { TEXTO_INDISPONIVEL } from '@/config'
import { Painel } from './ui/Bloco'

/** Estado honesto para telas que ainda não falam com a API. */
export function Indisponivel({ detalhe }: { detalhe?: string }) {
  return (
    <div className="grid gap-3 px-4 pb-8 lg:px-8">
      <Painel className="grid gap-2">
        <h2 className="text-texto-principal titulo-card">{TEXTO_INDISPONIVEL}</h2>
        {detalhe && <p className="text-texto-apagado texto-corpo">{detalhe}</p>}
      </Painel>
    </div>
  )
}
