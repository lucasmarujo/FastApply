import { AnimatePresence } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { LogoEmpresa } from '@/componentes/Empresa'
import { Pagina } from '@/componentes/mobile/Pagina'
import { plural } from '@/componentes/resumo'
import { Botao } from '@/componentes/ui/Botao'
import { BotaoSeta } from '@/componentes/ui/BotaoSeta'
import { Chip } from '@/componentes/ui/Chip'
import { Icone } from '@/componentes/ui/Icone'
import { useRoboAtivo } from '@/estado/integracoes'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'
import { Arrastavel, type Destino, Pendencias } from '../Fila'

const PRIMEIRAS = 3

/** Fila do robô no mobile (M03): a vaga da vez com a ação à vista. Sem vagas, a fila limpa (M15). */
export default function Fila() {
  const { fila, pendencias, enviarVaga, pularVaga } = useLoja()
  const roboAtivo = useRoboAtivo()
  const verEtapa = useTela((s) => s.verEtapa)
  const [destino, setDestino] = useState<Destino>('enviar')
  const [todas, setTodas] = useState(false)
  const paradas = useRef<HTMLDivElement>(null)
  const [vaga, ...proximas] = fila
  const decidir = (escolha: Destino) => {
    if (!vaga) return
    setDestino(escolha)
    if (escolha === 'enviar') enviarVaga(vaga.id)
    else pularVaga(vaga.id)
  }

  // Quem tocou em "Resolver" na tela Hoje já chega nas vagas paradas no captcha.
  useEffect(() => {
    if (!useTela.getState().irParaPendencias) return
    useTela.setState({ irParaPendencias: false })
    paradas.current?.scrollIntoView({ block: 'center' })
  }, [])

  return (
    <Pagina titulo="Fila do robô" resumo={vaga ? `${plural(fila.length, 'vaga esperando', 'vagas esperando')} sua decisão.` : 'Nada esperando'}>
      {vaga ? (
        <section aria-label="Vaga da vez" className="overflow-hidden rounded-[28px] bg-superficie-cartao p-5 pb-3">
          <AnimatePresence mode="popLayout" custom={destino} initial={false}>
            <Arrastavel key={vaga.id} decidir={decidir}>
              <Chip tipo="info" className="self-start">
                {roboAtivo ? 'Próxima a enviar' : 'Robô parado: envie na mão'}
              </Chip>
              <h2 className="mt-3 break-words text-texto-principal titulo-destaque">{vaga.empresa}</h2>
              <p className="mt-px text-texto-apagado texto-legenda">{[vaga.cargo, vaga.plataforma, vaga.salario ?? 'Salário não informado'].join(' · ')}</p>
              <Chip tipo="destaque" className="mt-[13px] self-start">
                Combina {vaga.aderencia} de 10
              </Chip>
              <h3 className="mt-6 text-texto-principal texto-rotulo">Sobre a vaga</h3>
              <div className="mt-3 grid gap-2.5">
                <Bloco titulo="Por que esta vaga">{vaga.motivo}.</Bloco>
                {vaga.palavras.length > 0 && <Bloco titulo="O robô destaca no currículo">{vaga.palavras.join(' · ')}</Bloco>}
              </div>
            </Arrastavel>
          </AnimatePresence>
          <BotaoSeta tipo="primario" onClick={() => decidir('enviar')} className="mt-4 w-full">
            Enviar agora
          </BotaoSeta>
          <Botao tipo="fantasma" onClick={() => decidir('pular')} className="mt-1 w-full">
            Pular esta vaga
          </Botao>
        </section>
      ) : (
        <div className="mx-auto grid max-w-[328px] justify-items-center py-20 text-center">
          <span aria-hidden className="grid size-[72px] place-items-center rounded-full bg-superficie-cartao text-texto-principal">
            <Icone nome="fila" />
          </span>
          <h2 className="mt-7 text-texto-principal titulo-card">A fila está limpa</h2>
          <p className="mt-3 text-texto-apagado texto-corpo">O robô enviou tudo o que encontrou. Na próxima busca chegam vagas novas.</p>
          <Botao tipo="claro" onClick={() => verEtapa('enviada')} className="mt-8">
            Ver o que foi enviado
          </Botao>
        </div>
      )}

      {proximas.length > 0 && (
        <section aria-labelledby="titulo-proximas" className="mt-5">
          <h2 id="titulo-proximas" className="text-texto-principal titulo-card">
            Próximas na fila
          </h2>
          <ol className="mt-1.5">
            {(todas ? proximas : proximas.slice(0, PRIMEIRAS)).map((v) => (
              <li key={v.id} className="flex min-h-16 items-center gap-3">
                <LogoEmpresa nome={v.empresa} />
                <span className="min-w-0 flex-1">
                  <b className="block text-texto-principal texto-corpo-forte">{v.empresa}</b>
                  <span className="block text-texto-apagado texto-legenda">{v.cargo}</span>
                </span>
                <span className="text-texto-principal tabular-nums texto-rotulo">
                  <span className="sr-only">Combina </span>
                  {v.aderencia}/10
                </span>
              </li>
            ))}
          </ol>
          {proximas.length > PRIMEIRAS && (
            <Botao tipo="escuro" aria-expanded={todas} onClick={() => setTodas((t) => !t)} className="mt-2 w-full">
              {todas ? 'Mostrar menos' : `Ver as ${proximas.length} próximas`}
            </Botao>
          )}
        </section>
      )}

      {pendencias.length > 0 && (
        <div ref={paradas} className="mt-5">
          <Pendencias />
        </div>
      )}
    </Pagina>
  )
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-superficie-elevada p-3.5">
      <p className="text-texto-apagado texto-detalhe">{titulo}</p>
      <p className="mt-2 text-texto-principal texto-corpo-medio">{children}</p>
    </div>
  )
}
