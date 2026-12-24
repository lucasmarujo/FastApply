import { act, render, screen } from '@testing-library/react'
import { Carregamento } from '@/componentes/Carregamento'

describe('carregamento animado', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('aparece imediatamente enquanto a sessão é consultada', () => {
    render(<Carregamento sessao />)
    expect(screen.getByRole('status')).toHaveTextContent('Preparando seu robô')
  })

  it('espera 300 ms no carregamento de telas', () => {
    const { unmount } = render(<Carregamento />)
    act(() => vi.advanceTimersByTime(299))
    expect(screen.queryByRole('status')).toBeNull()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.getByRole('status')).toHaveTextContent('Carregando tela…')
    unmount()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('cancela o temporizador se a tela abrir mais cedo', () => {
    const { unmount } = render(<Carregamento />)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
