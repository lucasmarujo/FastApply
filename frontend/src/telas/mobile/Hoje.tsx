import { useMemo } from 'react'
import { Marca } from '@/componentes/Marca'
import { MenuConta, usePessoa } from '@/componentes/MenuConta'
import { Pagina } from '@/componentes/mobile/Pagina'
import { plural, type Tarefa, useEstadoRobo, useTarefas } from '@/componentes/resumo'
import { Avatar } from '@/componentes/ui/Avatar'
import { Botao } from '@/componentes/ui/Botao'
import { Chip } from '@/componentes/ui/Chip'
import { avancou, DIAS_SEM_RESPOSTA, enviadasNoDia } from '@/dominio/funil'
import { abrirBusca } from '@/estado/busca'
import { META_DO_DIA, useLoja } from '@/estado/loja'
import { irPara } from '@/estado/rota'
import { useTela } from '@/estado/tela'
import { DIA } from '@/lib/datas'
import { CandidaturasReais } from '../Candidaturas'

const porcento = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 })

/** Hoje no mobile (M01): o que o robô fez, os números do dia e o que precisa da pessoa. */
export default function Hoje() {
  const demonstracao = useLoja((s) => s.demonstracao)
  return demonstracao ? <HojeDemo /> : <HojeReal />
}

function HojeReal() {
  return (
    <Pagina topo={<Topo />}>
      <h1 className="mt-5 text-texto-principal titulo-destaque">Hoje</h1>
      <CandidaturasReais recentes />
    </Pagina>
  )
}

function HojeDemo() {
  const candidaturas = useLoja((s) => s.candidaturas)
  const entrevistas = useLoja((s) => s.entrevistas)
  const pessoa = usePessoa()
  const robo = useEstadoRobo()
  const enviadas = useMemo(() => enviadasNoDia(candidaturas), [candidaturas])
  const { total, sim } = useMemo(() => {
    const vivas = candidaturas.filter((c) => !c.arquivada)
    return { total: vivas.length, sim: vivas.filter(avancou).length }
  }, [candidaturas])
  const agora = Date.now()
  const naSemana = entrevistas.filter((e) => e.inicio > agora && e.inicio < agora + 7 * DIA).length

  return (
    <Pagina topo={<Topo />}>
      <p className="mt-5 text-texto-apagado texto-corpo">
        Olá, {pessoa.nome.trim().split(/\s+/)[0] || 'você'}
        {!robo.ativo && ` · ${robo.titulo}`}
      </p>
      <h1 className="mt-1.5 text-texto-principal titulo-destaque">
        Seu robô {enviadas === 0 ? 'ainda não enviou' : 'enviou'}{' '}
        <span className="block text-texto-ciano">{enviadas === 0 ? 'vagas hoje.' : `${plural(enviadas, 'vaga', 'vagas')} hoje.`}</span>
      </h1>

      <div className="mt-[22px] grid grid-cols-2 gap-3 text-texto-sobre-cor">
        <a href="#candidaturas" className="col-span-2 flex h-40 flex-col rounded-[28px] bg-marca-ciano p-5 pb-4">
          <span className="flex items-center justify-between gap-3">
            <span className="texto-rotulo-medio">Enviadas hoje</span>
            <Chip tipo="alerta">meta {META_DO_DIA}</Chip>
          </span>
          <span className="titulo-display">{enviadas}</span>
          <span aria-hidden className="mt-auto h-2 overflow-hidden rounded-full bg-marca-ciano-escuro">
            <span className="block h-full rounded-full bg-texto-sobre-cor" style={{ width: `${Math.min(100, (enviadas / META_DO_DIA) * 100)}%` }} />
          </span>
        </a>
        <a href="#analises" className="flex min-h-[108px] flex-col rounded-cartao bg-marca-lima p-4 pb-1.5 max-[359px]:px-3.5">
          <span className="texto-detalhe">Responderam</span>
          <span className="mt-1 titulo-numero-medio">{porcento.format(total === 0 ? 0 : sim / total)}</span>
          <Chip className="mt-auto self-start">
            {sim} de {total}
          </Chip>
        </a>
        <a href="#agenda" className="flex min-h-[108px] flex-col rounded-cartao bg-marca-rosa p-4 pb-3 max-[359px]:px-3.5">
          <span className="texto-detalhe">Entrevistas</span>
          <span className="mt-1 titulo-numero-medio">{naSemana}</span>
          <span className="mt-auto texto-detalhe">nos próximos 7 dias</span>
        </a>
      </div>

      <PrecisaDeVoce />
    </Pagina>
  )
}

/** Só a logo e a conta. O que o desktop mostra no topo (busca e nova candidatura) fica no menu da conta. */
function Topo() {
  const pessoa = usePessoa()
  const abrir = useTela((s) => s.abrir)
  return (
    <div className="flex items-center justify-between">
      <Marca />
      <MenuConta
        posicao="abaixo"
        rotulo={`${pessoa.nome}, abrir menu da conta`}
        gatilho={() => <Avatar nome={pessoa.nome} foto={pessoa.foto} />}
        acoes={[
          { nome: 'Buscar', fazer: abrirBusca },
          { nome: 'Nova candidatura', fazer: () => abrir({ tipo: 'nova' }) },
        ]}
      />
    </div>
  )
}

function PrecisaDeVoce() {
  const tarefas = useTarefas()
  const arquivar = useLoja((s) => s.arquivar)
  const abrir = useTela((s) => s.abrir)
  const acao = (t: Tarefa) => {
    if (t.tipo === 'login')
      return { titulo: `O login da ${t.conta} venceu`, texto: 'O robô parou de enviar por lá', botao: 'Arrumar', fazer: () => irPara('integracoes') }
    if (t.tipo === 'captcha')
      return {
        titulo: `${plural(t.total, 'vaga parou', 'vagas pararam')} no captcha`,
        texto: 'As respostas já estão prontas',
        botao: 'Resolver',
        fazer: () => abrir({ tipo: 'pendencias' }),
      }
    return {
      titulo: `${plural(t.ids.length, 'candidatura', 'candidaturas')} sem resposta`,
      texto: `Há mais de ${DIAS_SEM_RESPOSTA} dias`,
      botao: 'Arquivar',
      fazer: () => arquivar(t.ids),
    }
  }
  return (
    <section aria-labelledby="titulo-tarefas" className="mt-5">
      <h2 id="titulo-tarefas" className="text-texto-principal titulo-card">
        Precisa de você
      </h2>
      {tarefas.length === 0 ? (
        <p className="mt-[11px] rounded-[20px] bg-superficie-cartao p-4 text-texto-apagado texto-corpo">Nada esperando. O robô segue sozinho.</p>
      ) : (
        <ul className="mt-[11px] grid gap-2">
          {tarefas.map((t, i) => {
            const { titulo, texto, botao, fazer } = acao(t)
            return (
              <li key={titulo} className="flex min-h-[66px] items-center gap-3 rounded-[20px] bg-superficie-cartao px-4 py-3">
                <span className="min-w-0 flex-1">
                  <b className="block text-texto-principal texto-corpo-forte">{titulo}</b>
                  <span className="block text-texto-apagado texto-legenda">{texto}</span>
                </span>
                <Botao tipo={i === 0 ? 'claro' : 'escuro'} tamanho="p" onClick={fazer}>
                  {botao}
                </Botao>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
