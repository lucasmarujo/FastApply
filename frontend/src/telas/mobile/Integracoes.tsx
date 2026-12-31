import { useMemo, useState } from 'react'
import { CartaoGoogle } from '@/componentes/integracoes/CartaoGoogle'
import { ArrumarLogin, LimitePorDia, Parear } from '@/componentes/integracoes/CartaoRobo'
import { Desconectar } from '@/componentes/integracoes/Desconectar'
import { RobosDaConta } from '@/componentes/integracoes/RobosDaConta'
import { Pagina } from '@/componentes/mobile/Pagina'
import { Botao } from '@/componentes/ui/Botao'
import { Chip } from '@/componentes/ui/Chip'
import { Icone } from '@/componentes/ui/Icone'
import { enviadasNoDia } from '@/dominio/funil'
import { CONTAS_DO_ROBO, type ContaDoRobo, enviadasHojePorPlataforma } from '@/dominio/robo'
import { useIntegracoes } from '@/estado/integracoes'
import { useLoja } from '@/estado/loja'

/** Integrações no mobile (M10): o robô, a agenda e uma linha por conta. Tocar na conta abre os ajustes dela. */
export default function Integracoes() {
  return useLoja((s) => s.demonstracao) ? <Demonstracao /> : <DaConta />
}

function DaConta() {
  return (
    <Pagina titulo="Integrações" resumo="Ligue o robô do seu computador." voltar>
      <div className="grid gap-3">
        <RobosDaConta />
      </div>
    </Pagina>
  )
}

function Demonstracao() {
  const conectado = useIntegracoes((s) => s.roboConectado)
  const google = useIntegracoes((s) => s.google.conectado)
  return (
    <Pagina titulo="Integrações" resumo={google ? 'Sua agenda está ligada.' : 'Falta ligar sua agenda.'} voltar>
      <div className="grid gap-3">
        {conectado ? <Robo /> : <Parear />}
        {google ? <CartaoGoogle /> : <LigarAgenda />}
      </div>
      {conectado && <Contas />}
    </Pagina>
  )
}

function Robo() {
  const desconectar = useIntegracoes((s) => s.desconectarRobo)
  const { candidaturas, roboLigado, alternarRobo } = useLoja()
  const hoje = useMemo(() => enviadasNoDia(candidaturas), [candidaturas])
  return (
    <section aria-labelledby="titulo-robo" className="rounded-[28px] bg-superficie-cartao p-5 pb-[18px]">
      <div className="flex items-start justify-between">
        <Chip tipo={roboLigado ? 'sucesso' : 'neutro'} className="gap-1.5">
          <span aria-hidden className="size-1.5 rounded-full bg-current" />
          {roboLigado ? 'Ligado' : 'Pausado'}
        </Chip>
        <span aria-hidden className="grid size-10 place-items-center rounded-full bg-marca-ciano text-texto-sobre-cor">
          <Icone nome="fila" />
        </span>
      </div>
      <h2 id="titulo-robo" className="text-texto-principal titulo-card">
        Robô de candidaturas
      </h2>
      <p className="mt-[5px] mb-[17px] text-texto-apagado texto-legenda">Enviou {hoje} hoje. Roda às 9h e às 19h.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Botao tipo="claro" tamanho="p" onClick={() => alternarRobo(!roboLigado)}>
          {roboLigado ? 'Pausar' : 'Ligar'}
        </Botao>
        <Desconectar
          titulo="Desconectar o robô?"
          aviso="Ele para de enviar candidaturas agora. As que já foram enviadas continuam no quadro."
          onConfirmar={desconectar}
          className="h-[34px] bg-transparent px-4 text-texto-principal"
        />
      </div>
    </section>
  )
}

function LigarAgenda() {
  const conectar = useIntegracoes((s) => s.conectarGoogle)
  return (
    <section aria-labelledby="titulo-agenda" className="rounded-[28px] bg-marca-rosa p-5 text-texto-sobre-cor">
      <h2 id="titulo-agenda" className="titulo-card">
        Ligue sua agenda
      </h2>
      <p className="mt-[5px] mb-5 texto-legenda">As entrevistas entram sozinhas no Google Agenda e aqui.</p>
      <Botao tipo="escuro" tamanho="p" onClick={conectar}>
        Ligar o Google Agenda
      </Botao>
      <p className="mt-3 texto-detalhe">Protótipo: ainda não abre o Google de verdade.</p>
    </section>
  )
}

function Contas() {
  const candidaturas = useLoja((s) => s.candidaturas)
  const enviadas = useMemo(() => enviadasHojePorPlataforma(candidaturas), [candidaturas])
  return (
    <section aria-labelledby="titulo-contas" className="mt-6">
      <h2 id="titulo-contas" className="text-texto-principal titulo-card">
        Contas do robô
      </h2>
      <ul className="mt-[11px] grid gap-2">
        {CONTAS_DO_ROBO.map((conta) => (
          <ContaAjustavel key={conta} conta={conta} enviadas={enviadas.get(conta) ?? 0} />
        ))}
        <li className="flex min-h-[68px] flex-col justify-center rounded-[20px] bg-superficie-cartao px-4 py-3">
          <b className="text-texto-principal texto-corpo-forte">Ashby, Greenhouse e Lever</b>
          <span className="text-texto-apagado texto-legenda">Não pedem login</span>
        </li>
      </ul>
    </section>
  )
}

function ContaAjustavel({ conta, enviadas }: { conta: ContaDoRobo; enviadas: number }) {
  const { logada, teto } = useIntegracoes((s) => s.contas[conta])
  const [aberta, setAberta] = useState(false)
  return (
    <li className="rounded-[20px] bg-superficie-cartao">
      <button
        type="button"
        aria-expanded={aberta}
        onClick={() => setAberta((a) => !a)}
        className="flex min-h-[68px] w-full items-center gap-3 rounded-[20px] px-4 py-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <b className="block text-texto-principal texto-corpo-forte">{conta}</b>
          <span className="block text-texto-apagado texto-legenda">{logada ? `${enviadas} de ${teto} por dia` : 'O robô parou por lá'}</span>
        </span>
        <Chip tipo={logada ? 'sucesso' : 'alerta'}>{logada ? 'Ativa' : 'Login venceu'}</Chip>
        <span aria-hidden className={`text-texto-apagado transition-transform ${aberta ? 'rotate-90' : ''}`}>
          ›
        </span>
      </button>
      {aberta && (
        <div className="px-4 pb-4">
          {logada ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-texto-suave texto-legenda">Limite por dia</span>
              <LimitePorDia conta={conta} teto={teto} />
            </div>
          ) : (
            <ArrumarLogin conta={conta} />
          )}
        </div>
      )}
    </li>
  )
}
