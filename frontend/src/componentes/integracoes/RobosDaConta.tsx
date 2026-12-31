import { useEffect, useRef, useState } from 'react'
import type { Robo } from '@/api/robos'
import { useIntegracoes } from '@/estado/integracoes'
import { Painel } from '../ui/Bloco'
import { Botao } from '../ui/Botao'
import { Comando } from './Comando'
import { Desconectar } from './Desconectar'

/** 6 leituras por minuto, bem abaixo das 120 que a conta tem. */
export const INTERVALO_DA_LISTA = 10_000

const COMANDO = 'node --env-file-if-exists=.env conta/robo.mjs'

/** Os robôs da conta e o código para conectar mais um. Só atualiza enquanto está na tela e com a aba visível. */
export function RobosDaConta() {
  const listar = useIntegracoes((s) => s.listarRobos)
  useEffect(() => {
    const atualizar = () => {
      if (document.visibilityState === 'visible') void listar()
    }
    atualizar()
    const relogio = setInterval(atualizar, INTERVALO_DA_LISTA)
    document.addEventListener('visibilitychange', atualizar)
    return () => {
      clearInterval(relogio)
      document.removeEventListener('visibilitychange', atualizar)
    }
  }, [listar])
  return (
    <>
      <Lista />
      <Conectar />
    </>
  )
}

function Lista() {
  const { robos, erroDaLista, listarRobos } = useIntegracoes()
  const titulo = useRef<HTMLHeadingElement>(null)
  const tentarDeNovo = () => {
    useIntegracoes.setState({ erroDaLista: null })
    titulo.current?.focus() // o botão some junto com o erro
    void listarRobos()
  }
  return (
    <Painel aria-labelledby="titulo-robos" className="flex flex-col gap-4">
      <h2 id="titulo-robos" ref={titulo} tabIndex={-1} className="text-texto-principal titulo-card">
        Seus robôs
      </h2>
      {erroDaLista && (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-texto-principal texto-legenda">
            Não foi possível {robos ? 'atualizar' : 'carregar'} os robôs. {erroDaLista}
          </p>
          <Botao tipo="claro" tamanho="p" onClick={tentarDeNovo}>
            Tentar de novo
          </Botao>
        </div>
      )}
      {!robos && !erroDaLista && (
        <p role="status" className="text-texto-apagado texto-legenda">
          Carregando robôs…
        </p>
      )}
      {robos?.length === 0 && <p className="text-texto-apagado texto-legenda">Nenhum robô conectado ainda.</p>}
      {robos && robos.length > 0 && (
        <ul className="grid gap-2">
          {robos.map((robo) => (
            <Linha key={robo.id} robo={robo} aoRemover={() => titulo.current?.focus()} />
          ))}
        </ul>
      )}
      {robos?.some((r) => !r.online) && (
        <div className="grid gap-2">
          <p className="text-texto-apagado texto-detalhe">Para um robô ficar online, deixe isto rodando no computador dele:</p>
          <Comando texto={`${COMANDO} ligar`} />
        </div>
      )}
    </Painel>
  )
}

function Linha({ robo: { id, nome, versao, online }, aoRemover }: { robo: Robo; aoRemover(): void }) {
  const remover = useIntegracoes((s) => s.removerRobo)
  const erro = useIntegracoes((s) => (s.erroAoDesconectar?.id === id ? s.erroAoDesconectar.texto : null))
  return (
    <li aria-label={nome} className="grid gap-2 rounded-bloco bg-superficie-elevada p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-words text-texto-principal texto-rotulo">{nome}</p>
          <p className="flex items-center gap-1.5 text-texto-apagado texto-detalhe">
            <span aria-hidden className={`size-2 rounded-full ${online ? 'bg-status-verde' : 'bg-status-coral'}`} />
            {online ? 'Online' : 'Offline'} · {versao ? `versão ${versao}` : 'versão ainda não informada'}
          </p>
        </div>
        <Desconectar
          titulo={`Desconectar ${nome}?`}
          rotulo={`Desconectar ${nome}`}
          aviso={`${nome} perde o acesso à sua conta na hora. Para voltar, será preciso um código novo.`}
          onConfirmar={() => void remover(id).then((saiu) => saiu && aoRemover())}
        />
      </div>
      {erro && (
        <p role="alert" className="text-texto-principal texto-legenda">
          Não foi possível desconectar. {erro}
        </p>
      )}
    </li>
  )
}

function Conectar() {
  const { robos, convite, gerando, erroDoCodigo, gerarCodigo } = useIntegracoes()
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    if (!convite) return
    setAgora(Date.now())
    const relogio = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(relogio)
  }, [convite])
  const segundos = convite ? Math.max(0, Math.ceil((convite.expiraEm - agora) / 1000)) : 0
  const venceu = convite !== null && segundos === 0
  return (
    <Painel aria-labelledby="titulo-conectar" className="flex flex-col gap-4">
      <div>
        <h2 id="titulo-conectar" className="text-texto-principal titulo-card">
          Conecte seu robô
        </h2>
        <p className="mt-1 text-texto-apagado texto-legenda">Ele roda no seu computador e liga para cá. Você não abre porta nenhuma.</p>
      </div>
      <p aria-live="polite" className={venceu ? 'text-texto-principal texto-rotulo' : 'sr-only'}>
        {venceu ? 'O código venceu.' : convite ? 'Código gerado.' : ''}
      </p>
      {convite && !venceu && (
        <>
          <div className="rounded-bloco bg-superficie-elevada p-6 text-center">
            <p className="text-texto-apagado texto-detalhe">Código de conexão</p>
            <p className="my-2 break-all font-mono text-[clamp(28px,5vw,40px)] leading-none font-medium text-texto-principal">{convite.codigo}</p>
            <p className="text-texto-apagado tabular-nums texto-detalhe">
              Vale por {Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, '0')} e só uma vez
            </p>
          </div>
          <div className="grid gap-2">
            <p className="text-texto-principal texto-rotulo">Rode na pasta apply_automation do robô</p>
            <Comando texto={`${COMANDO} conectar ${convite.codigo} "Notebook de casa"`} />
            <p className="text-texto-apagado texto-detalhe">Troque o nome entre aspas se quiser.</p>
          </div>
        </>
      )}
      {erroDoCodigo && (
        <p role="alert" className="text-texto-principal texto-legenda">
          {erroDoCodigo}
        </p>
      )}
      <Botao disabled={!robos} onClick={() => void gerarCodigo()} className="self-start">
        {gerando ? 'Gerando…' : convite ? 'Gerar outro código' : 'Gerar código'}
      </Botao>
    </Painel>
  )
}
