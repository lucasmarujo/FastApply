import { useSyncExternalStore } from 'react'

export const ROTAS = ['hoje', 'candidaturas', 'fila', 'agenda', 'analises', 'mentor', 'integracoes', 'perfil', 'dados'] as const
export type Rota = (typeof ROTAS)[number]
/** "Seus dados" só é uma tela separada no mobile. No desktop, faz parte do Perfil. */
export type RotaDesktop = Exclude<Rota, 'dados'>

const assinar = (avisar: () => void) => {
  addEventListener('hashchange', avisar)
  return () => removeEventListener('hashchange', avisar)
}

export const rotaAtual = (): Rota => {
  const nome = location.hash.slice(1)
  return ROTAS.find((rota) => rota === nome) ?? 'hoje'
}

export const useRota = () => useSyncExternalStore(assinar, rotaAtual)
export const irPara = (rota: Rota, trocar = false) => {
  if (trocar) location.replace(`#${rota}`)
  else location.hash = rota
}
