import { useEffect, useState } from 'react'
import { Bumerangue } from './Marca'

export function Carregamento({ sessao = false }: { sessao?: boolean }) {
  const [visivel, setVisivel] = useState(sessao)
  useEffect(() => {
    if (sessao) return
    const atraso = window.setTimeout(() => setVisivel(true), 300)
    return () => window.clearTimeout(atraso)
  }, [sessao])

  if (!visivel) return null

  return (
    <div
      role="status"
      className="grid h-full min-h-36 place-content-center justify-items-center gap-3 overflow-hidden bg-superficie-fundo p-4 text-center text-texto-apagado"
    >
      <Bumerangue className={`${sessao ? 'w-24 sm:w-36' : 'w-10'} animacao-arremesso text-texto-ciano`} />
      {sessao && <span className="text-texto-principal titulo-destaque">FastApply</span>}
      <span>{sessao ? 'Preparando seu robô' : 'Carregando tela…'}</span>
    </div>
  )
}
