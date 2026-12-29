import { render, screen, waitFor } from '@testing-library/react'
import { App } from '@/App'

vi.mock('@/recursosMotion', () => {
  throw new Error('Chunk de animação indisponível')
})

beforeAll(() => {
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((media: string) => ({ matches: true, media, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})

it('exibe a tela mesmo quando os recursos de animação não carregam', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ id: '1', usuario: 'ana', nome: 'Ana', foto_url: null, criada_em: '2026-12-14T00:00:00Z' })),
  )
  try {
    render(<App />)
    expect(await screen.findByRole('heading', { name: /Olá, Ana/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('main').firstElementChild).toHaveStyle({ opacity: '1' }))
  } finally {
    vi.unstubAllGlobals()
  }
})
