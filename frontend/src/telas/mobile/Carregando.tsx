import type { ReactNode } from 'react'
import { Marca } from '@/componentes/Marca'
import { Pagina } from '@/componentes/mobile/Pagina'
import { BotaoRedondo } from '@/componentes/ui/BotaoRedondo'
import { Esqueleto } from '@/componentes/ui/Esqueleto'
import { irPara, type Rota } from '@/estado/rota'
import { cn } from '@/lib/cn'

/** Carregando (M16): o esqueleto da tela que vai abrir. Aparece enquanto o site confere a conta ou baixa a tela. */
export function Carregando({ rota }: { rota: Rota }) {
  const Corpo = CORPO[rota]
  return (
    <div data-carregando={rota} className="h-full overflow-hidden bg-superficie-fundo">
      <span role="status" className="sr-only">
        Carregando...
      </span>
      <Corpo />
    </div>
  )
}

const CORPO: Record<Rota, () => ReactNode> = {
  hoje: Hoje,
  candidaturas: Candidaturas,
  fila: Fila,
  agenda: Agenda,
  perfil: Perfil,
  mentor: Mentor,
  analises: Analises,
  integracoes: Integracoes,
  dados: Dados,
}

/** Ocupa o mesmo espaço do título de verdade, para nada pular quando a tela chega. */
function Titulo({ largura, resumo = true, voltar = false }: { largura: string; resumo?: boolean; voltar?: boolean }) {
  return (
    <div className="flex flex-col pb-[15px]">
      {voltar && <BotaoRedondo acao="voltar" aria-label="Voltar para o Perfil" onClick={() => irPara('perfil')} className="mb-3" />}
      <Esqueleto className={cn('my-[9px] h-[37px] max-w-full', largura)} />
      {resumo && <Esqueleto className="mt-[6px] mb-px h-[13px] w-[190px]" />}
    </div>
  )
}

const Bloco = ({ className, children }: { className?: string; children?: ReactNode }) => (
  <div className={cn('rounded-[28px] bg-superficie-cartao p-5', className)}>{children}</div>
)

/** Linhas repetidas: um círculo (opcional), dois textos e um valor no fim (opcional). */
function Linhas({
  total,
  altura,
  circulo = false,
  valor = false,
  solta = false,
}: {
  total: number
  altura: string
  circulo?: boolean
  valor?: boolean
  solta?: boolean
}) {
  return Array.from({ length: total }, (_, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: as linhas são iguais e nunca mudam de ordem
    <div key={i} className={cn('flex items-center gap-3', altura, !solta && 'rounded-[20px] bg-superficie-cartao px-4')}>
      {circulo && <Esqueleto className="size-10 shrink-0 rounded-full" />}
      <div className="min-w-0 flex-1">
        <Esqueleto className="w-[150px] max-w-full" />
        <Esqueleto className="mt-2 h-3 w-[110px] max-w-full" />
      </div>
      {valor && <Esqueleto className="w-10 shrink-0" />}
    </div>
  ))
}

function Hoje() {
  return (
    <Pagina topo={<Marca />}>
      <Esqueleto className="mt-[26px] w-[120px]" />
      <Esqueleto className="mt-4 h-9 w-[300px] max-w-full" />
      <Esqueleto className="mt-2 h-9 w-[220px]" />
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Bloco className="col-span-2 h-40 pt-[22px]">
          <Esqueleto className="w-[110px]" />
          <Esqueleto className="mt-5 h-14 w-[90px]" />
          <Esqueleto className="mt-6 h-2 w-full" />
        </Bloco>
        {['respostas', 'entrevistas'].map((bloco) => (
          <Bloco key={bloco} className="h-[108px] rounded-cartao px-4 pt-[18px]">
            <Esqueleto className="w-20" />
            <Esqueleto className="mt-3 h-7 w-[60px]" />
          </Bloco>
        ))}
      </div>
      <Esqueleto className="mt-6 h-5 w-[150px]" />
      <div className="mt-3 grid gap-2">
        <Linhas total={2} altura="h-[66px]" />
      </div>
    </Pagina>
  )
}

function Candidaturas() {
  return (
    <Pagina>
      <Titulo largura="w-[260px]" />
      <div className="h-11 rounded-full bg-superficie-cartao" />
      <div className="mt-3.5 flex gap-2 overflow-hidden">
        {['enviada', 'triagem', 'tecnica', 'final'].map((etapa) => (
          <Esqueleto key={etapa} className="h-[34px] w-[104px] shrink-0 rounded-full" />
        ))}
      </div>
      <div className="mt-4 grid gap-3">
        {['a', 'b', 'c', 'd'].map((cartao) => (
          <Bloco key={cartao} className="h-[116px] rounded-bloco px-3.5 pt-3">
            <Esqueleto className="h-5 w-[150px] rounded-full" />
            <Esqueleto className="mt-4 w-[120px]" />
            <Esqueleto className="mt-2 h-3 w-[160px]" />
            <Esqueleto className="mt-2.5 h-3 w-[90px]" />
          </Bloco>
        ))}
      </div>
    </Pagina>
  )
}

function Fila() {
  return (
    <Pagina>
      <Titulo largura="w-[230px]" />
      <Bloco className="pb-6">
        <Esqueleto className="h-7 w-[120px] rounded-full" />
        <Esqueleto className="mt-5 h-9 w-[200px]" />
        <Esqueleto className="mt-3 h-3 w-[220px] max-w-full" />
        <Esqueleto className="mt-4 h-7 w-[130px] rounded-full" />
        <Esqueleto className="mt-7 w-[90px]" />
        <Esqueleto className="mt-3 h-[70px] w-full rounded-[20px]" />
        <Esqueleto className="mt-2.5 h-[70px] w-full rounded-[20px]" />
        <Esqueleto className="mt-4 h-[60px] w-full rounded-full" />
      </Bloco>
      <Esqueleto className="mt-6 h-5 w-[160px]" />
      <div className="mt-2">
        <Linhas total={3} altura="h-16" circulo valor solta />
      </div>
    </Pagina>
  )
}

function Agenda() {
  return (
    <Pagina>
      <Titulo largura="w-[160px]" />
      <div className="flex justify-between pb-[21px]">
        {['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'].map((dia) => (
          <div key={dia} className="grid w-10 justify-items-center gap-2">
            <Esqueleto className="h-3 w-6" />
            <Esqueleto className="size-10 rounded-full" />
          </div>
        ))}
      </div>
      <Bloco className="mt-1.5 h-[169px]">
        <Esqueleto className="w-[150px]" />
        <Esqueleto className="mt-5 h-9 w-[210px]" />
        <Esqueleto className="mt-3 h-3 w-[180px]" />
        <Esqueleto className="mt-4 h-8 w-[86px] rounded-full" />
      </Bloco>
      <Esqueleto className="mt-6 h-5 w-[80px]" />
      <div className="mt-3 grid gap-2">
        <Linhas total={3} altura="h-[74px]" valor />
      </div>
    </Pagina>
  )
}

function Perfil() {
  return (
    <Pagina>
      <Titulo largura="w-[130px]" resumo={false} />
      <div className="grid gap-3">
        <Bloco className="flex h-28 items-center gap-4">
          <Esqueleto className="size-[72px] shrink-0 rounded-full" />
          <div className="min-w-0 flex-1">
            <Esqueleto className="h-5 w-[140px] max-w-full" />
            <Esqueleto className="mt-2 h-3 w-[110px] max-w-full" />
          </div>
        </Bloco>
        <Bloco className="flex h-32 items-center gap-4 p-4">
          <Esqueleto className="size-24 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1">
            <Esqueleto className="w-[90px]" />
            <Esqueleto className="mt-3 h-3 w-full" />
            <Esqueleto className="mt-2 h-3 w-2/3" />
          </div>
        </Bloco>
      </div>
      <div className="mt-4 grid gap-2">
        <Linhas total={4} altura="h-[72px]" circulo />
      </div>
    </Pagina>
  )
}

function Mentor() {
  return (
    <div className="mx-auto flex h-full max-w-[640px] flex-col px-4 pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <Titulo largura="w-[200px]" voltar />
      <Bloco className="w-[78%] rounded-[22px] px-4">
        <Esqueleto className="w-full" />
        <Esqueleto className="mt-2 w-2/3" />
      </Bloco>
      <div className="mt-auto flex gap-2 overflow-hidden pb-4">
        <Esqueleto className="h-[34px] w-[220px] shrink-0 rounded-full" />
        <Esqueleto className="h-[34px] w-[220px] shrink-0 rounded-full" />
      </div>
      <div className="h-[60px] shrink-0 rounded-full bg-superficie-cartao" />
    </div>
  )
}

function Analises() {
  return (
    <Pagina voltar>
      <Titulo largura="w-[160px]" voltar />
      <Bloco className="h-[132px]">
        <Esqueleto className="w-[95px]" />
        <Esqueleto className="mt-5 h-14 w-[110px]" />
      </Bloco>
      <Bloco className="mt-3 h-[236px]">
        <Esqueleto className="w-[240px] max-w-full" />
        <div className="mt-7 flex h-[150px] items-end justify-between px-2">
          {['h-6', 'h-16', 'h-12', 'h-28', 'h-32'].map((altura) => (
            <Esqueleto key={altura} className={cn('w-10 rounded-md', altura)} />
          ))}
        </div>
      </Bloco>
      <Esqueleto className="mt-6 h-5 w-[140px]" />
      <div className="mt-3">
        <Linhas total={4} altura="h-16" circulo valor solta />
      </div>
    </Pagina>
  )
}

function Integracoes() {
  return (
    <Pagina voltar>
      <Titulo largura="w-[230px]" voltar />
      <div className="grid gap-3">
        {['robo', 'agenda'].map((cartao) => (
          <Bloco key={cartao} className="h-[176px]">
            <Esqueleto className="h-7 w-20 rounded-full" />
            <Esqueleto className="mt-4 h-5 w-[190px]" />
            <Esqueleto className="mt-2 h-3 w-[210px] max-w-full" />
            <Esqueleto className="mt-4 h-[34px] w-[110px] rounded-full" />
          </Bloco>
        ))}
      </div>
      <Esqueleto className="mt-7 h-5 w-[130px]" />
      <div className="mt-3 grid gap-2">
        <Linhas total={3} altura="h-[68px]" valor />
      </div>
    </Pagina>
  )
}

function Dados() {
  return (
    <Pagina voltar>
      <Titulo largura="w-[210px]" voltar />
      <Bloco className="h-[620px] p-7">
        <Esqueleto className="h-5 w-[110px]" />
        {['nome', 'cargo'].map((campo) => (
          <div key={campo} className="mt-6">
            <Esqueleto className="h-3 w-20" />
            <Esqueleto className="mt-2 h-[50px] w-full rounded-controle" />
          </div>
        ))}
        <Esqueleto className="mt-8 h-5 w-[170px]" />
        <Esqueleto className="mt-5 h-[190px] w-full rounded-[20px]" />
      </Bloco>
    </Pagina>
  )
}
