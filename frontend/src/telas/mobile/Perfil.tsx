import { usePessoa } from '@/componentes/MenuConta'
import { Pagina } from '@/componentes/mobile/Pagina'
import { plural } from '@/componentes/resumo'
import { Avatar } from '@/componentes/ui/Avatar'
import { Icone, type NomeIcone } from '@/componentes/ui/Icone'
import { faixaDaNota, NOTA_BOA } from '@/dominio/ats'
import { useAts } from '@/estado/ats'
import { useLoja } from '@/estado/loja'
import type { Rota } from '@/estado/rota'
import { Medidor } from '../Perfil'

const ATALHOS: { rota: Rota; nome: string; texto: string; icone: NomeIcone; cor: string }[] = [
  { rota: 'mentor', nome: 'Mentor IA', texto: 'Pergunte sobre seus gaps', icone: 'mentor', cor: 'bg-marca-violeta-fundo' },
  { rota: 'analises', nome: 'Análises', texto: 'Quem responde e quando', icone: 'analises', cor: 'bg-marca-lima-fundo' },
  { rota: 'integracoes', nome: 'Integrações', texto: 'Robô, contas e Google Agenda', icone: 'integracoes', cor: 'bg-marca-ciano-chip' },
  { rota: 'dados', nome: 'Seus dados', texto: 'Nome, cargo e currículo .tex', icone: 'perfil', cor: 'bg-superficie-elevada' },
]

/** Perfil no mobile (M05): quem é, a nota do currículo e o caminho para as telas que não têm aba. */
export default function Perfil() {
  const perfil = useLoja((s) => s.perfil)
  const pessoa = usePessoa()
  const ats = useAts(perfil.tex)
  const nome = perfil.nome || pessoa.nome
  const faltam = NOTA_BOA - ats.nota
  const meta = faltam > 0 ? ` ${faltam === 1 ? 'Falta' : 'Faltam'} ${plural(faltam, 'ponto', 'pontos')} para passar bem.` : ''
  return (
    <Pagina titulo="Perfil">
      <div className="grid gap-3">
        <div className="flex items-center gap-4 rounded-[28px] bg-superficie-cartao p-5">
          <Avatar nome={nome} foto={pessoa.foto} tamanho="g" />
          <div className="min-w-0">
            <p className="break-words text-texto-principal titulo-card">{nome}</p>
            <p className="mt-1 text-texto-apagado texto-legenda">{perfil.cargo || 'Cargo que você busca'}</p>
          </div>
        </div>
        <a href="#dados" className="flex min-h-32 items-center gap-4 rounded-[28px] bg-marca-amarelo p-4 text-texto-sobre-cor">
          <Medidor nota={ats.nota} compacto />
          <span className="min-w-0">
            <span className="block texto-rotulo-medio">Nota de ATS</span>
            <span className="mt-1.5 block text-texto-sobre-cor-suave texto-legenda">
              {ats.vazio ? 'Sem currículo ainda. Cole o .tex e a nota aparece.' : `${faixaDaNota(ats.nota)}.${meta}`}
            </span>
          </span>
        </a>
      </div>
      <nav aria-label="Atalhos" className="mt-4 grid gap-2">
        {ATALHOS.map((a) => (
          <a key={a.rota} href={`#${a.rota}`} className="flex min-h-[72px] items-center gap-3.5 rounded-[20px] bg-superficie-cartao px-4 py-3">
            <span aria-hidden className={`grid size-10 shrink-0 place-items-center rounded-full text-texto-principal ${a.cor}`}>
              <Icone nome={a.icone} />
            </span>
            <span className="min-w-0 flex-1">
              <b className="block text-texto-principal texto-corpo-forte">{a.nome}</b>
              <span className="block text-texto-apagado texto-legenda">{a.texto}</span>
            </span>
            <span aria-hidden className="text-[17px] text-texto-apagado">
              →
            </span>
          </a>
        ))}
      </nav>
    </Pagina>
  )
}
