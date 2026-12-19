import { useState } from 'react'
import { PLATAFORMAS, type Plataforma } from '@/dominio/tipos'
import { useDesktop } from '@/estado/largura'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'
import { Botao } from './ui/Botao'
import { BotaoRedondo } from './ui/BotaoRedondo'
import { BotaoSeta } from './ui/BotaoSeta'
import { Campo } from './ui/Campo'
import { OpcaoSegmentada } from './ui/OpcaoSegmentada'

const OPCOES = PLATAFORMAS.map((valor) => ({ valor, nome: valor }))

/** Nova candidatura, para vagas enviadas por fora do robô: um modal no desktop (D01 e D02) e uma folha que sobe de baixo no mobile (M11). */
export function FormularioNova() {
  const adicionar = useLoja((s) => s.adicionar)
  const fechar = useTela((s) => s.fechar)
  const desktop = useDesktop()
  const [empresa, setEmpresa] = useState('')
  const [cargo, setCargo] = useState('')
  const [plataforma, setPlataforma] = useState<Plataforma>('LinkedIn')
  const [tentou, setTentou] = useState(false)
  const falta = { empresa: empresa.trim() === '', cargo: cargo.trim() === '' }

  return (
    <form
      noValidate
      className={desktop ? 'grid gap-5 p-8' : 'mx-auto grid w-full max-w-[640px] gap-[18px] px-4 pb-6'}
      onSubmit={(e) => {
        e.preventDefault()
        setTentou(true)
        if (falta.empresa || falta.cargo) return
        adicionar({ empresa: empresa.trim(), cargo: cargo.trim(), plataforma })
        fechar()
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <h2
          id="titulo-modal"
          className="font-titulo text-[36px] leading-tight font-medium tracking-[-0.5px] text-texto-principal max-lg:tracking-normal max-[359px]:text-[32px]"
        >
          Nova candidatura
        </h2>
        {desktop && <BotaoRedondo acao="fechar" aria-label="Fechar" onClick={fechar} />}
      </div>
      {desktop && <p className="-mt-2 text-texto-suave texto-legenda">Para vagas que você enviou por fora do robô. Ela entra no quadro como Enviada.</p>}
      <Campo
        id="nova-empresa"
        rotulo="Empresa"
        autoFocus={desktop}
        value={empresa}
        onChange={(e) => setEmpresa(e.target.value)}
        erro={tentou && falta.empresa ? 'Escreva o nome da empresa.' : null}
      />
      <Campo id="nova-cargo" rotulo="Cargo" value={cargo} onChange={(e) => setCargo(e.target.value)} erro={tentou && falta.cargo ? 'Escreva o cargo.' : null} />
      <div className="grid min-w-0 gap-2">
        <p className="text-texto-apagado texto-detalhe">Plataforma</p>
        <OpcaoSegmentada
          rotulo="Plataforma"
          opcoes={OPCOES}
          valor={plataforma}
          aoMudar={setPlataforma}
          className="self-start max-lg:max-w-full max-lg:flex-nowrap max-lg:justify-self-start max-lg:overflow-x-auto max-lg:[scrollbar-width:none]"
        />
      </div>
      {desktop ? (
        <div className="mt-1 flex justify-end gap-2">
          <Botao tipo="fantasma" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao type="submit">Adicionar</Botao>
        </div>
      ) : (
        <BotaoSeta type="submit" tipo="primario" className="w-full">
          Adicionar
        </BotaoSeta>
      )}
    </form>
  )
}
