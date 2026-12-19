import { useSyncExternalStore } from 'react'

/** A mesma medida do `lg` do Tailwind. Daqui para cima vale o desktop; abaixo, as telas próprias do mobile. */
const DESKTOP = '(min-width: 64rem)'

function assinar(avisar: () => void) {
  const consulta = matchMedia(DESKTOP)
  consulta.addEventListener('change', avisar)
  return () => consulta.removeEventListener('change', avisar)
}

export const useDesktop = () => useSyncExternalStore(assinar, () => matchMedia(DESKTOP).matches)
