import { Indisponivel } from '@/componentes/Indisponivel'
import { CartaoGoogle } from '@/componentes/integracoes/CartaoGoogle'
import { CartaoRobo, ContasDoRobo } from '@/componentes/integracoes/CartaoRobo'
import { useLoja } from '@/estado/loja'

export default function Integracoes() {
  const demonstracao = useLoja((s) => s.demonstracao)
  if (!demonstracao) return <Indisponivel />
  return (
    <div className="grid gap-3 px-4 pb-8 lg:grid-cols-2 lg:px-8">
      <CartaoRobo />
      <CartaoGoogle />
      <ContasDoRobo />
    </div>
  )
}
