import { CartaoGoogle } from '@/componentes/integracoes/CartaoGoogle'
import { CartaoRobo, ContasDoRobo } from '@/componentes/integracoes/CartaoRobo'
import { RobosDaConta } from '@/componentes/integracoes/RobosDaConta'
import { useLoja } from '@/estado/loja'

export default function Integracoes() {
  const demonstracao = useLoja((s) => s.demonstracao)
  if (!demonstracao)
    return (
      <div className="grid items-start gap-3 px-4 pb-8 lg:grid-cols-2 lg:px-8">
        <RobosDaConta />
      </div>
    )
  return (
    <div className="grid gap-3 px-4 pb-8 lg:grid-cols-2 lg:px-8">
      <CartaoRobo />
      <CartaoGoogle />
      <ContasDoRobo />
    </div>
  )
}
