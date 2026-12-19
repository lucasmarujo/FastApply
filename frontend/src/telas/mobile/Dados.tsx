import { Pagina } from '@/componentes/mobile/Pagina'
import Perfil from '../Perfil'

/** Seus dados no mobile: o mesmo formulário do Perfil do desktop, com a nota detalhada embaixo. */
export default function Dados() {
  return (
    <Pagina titulo="Seus dados" resumo="O que o robô usa para preencher as vagas" voltar>
      <div className="-mx-4">
        <Perfil />
      </div>
    </Pagina>
  )
}
