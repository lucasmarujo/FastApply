import { useSyncExternalStore } from 'react'
import { irPara, type Rota, rotaAtual } from './rota'

/*
  A busca em tela cheia do mobile mora no histórico do navegador.
  Assim, o voltar do celular fecha a busca em vez de sair da tela.
*/
const ouvintes = new Set<() => void>()
const aberta = () => (history.state as { busca?: boolean } | null)?.busca === true

function assinar(avisar: () => void) {
  ouvintes.add(avisar)
  addEventListener('popstate', avisar)
  addEventListener('hashchange', avisar)
  return () => {
    ouvintes.delete(avisar)
    removeEventListener('popstate', avisar)
    removeEventListener('hashchange', avisar)
  }
}

export const useBuscaAberta = () => useSyncExternalStore(assinar, aberta)

export function abrirBusca() {
  if (aberta()) return
  history.pushState({ busca: true }, '')
  for (const avisar of ouvintes) avisar()
}

export function fecharBusca() {
  if (aberta()) history.back()
}

/** Vai para a tela escolhida no lugar da busca, para o voltar cair na tela de antes. */
export function irDaBusca(rota: Rota) {
  if (rota === rotaAtual()) return fecharBusca()
  irPara(rota, true)
}
