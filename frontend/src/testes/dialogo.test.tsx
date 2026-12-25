import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { domMax, LazyMotion } from 'motion/react'
import { Avisos } from '@/componentes/Avisos'
import { Modais } from '@/componentes/Modais'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'

const loja = useLoja.getState()
const tela = useTela.getState()

function montar() {
  return render(
    <LazyMotion features={domMax}>
      <button type="button" onClick={(e) => useTela.getState().abrir({ tipo: 'nova' }, e.currentTarget)}>
        Abrir
      </button>
      <Modais />
      <Avisos />
    </LazyMotion>,
  )
}

beforeAll(() => {
  // O jsdom ainda não tem o modal nativo nem o popover.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  // Sem popover, a camada do aviso fica fechada para o jsdom: por isso o hidden: true nas buscas do aviso.
  HTMLElement.prototype.showPopover = () => {}
  HTMLElement.prototype.hidePopover = () => {}
  window.matchMedia = ((media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
beforeEach(() => {
  useLoja.setState(loja, true)
  useTela.setState(tela, true)
})

describe('modais', () => {
  it('permite fechar a nova candidatura enquanto o formulário carrega', async () => {
    montar()
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    expect(screen.getByRole('dialog', { name: 'Nova candidatura' })).toHaveTextContent('Carregando')
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('abre com o nome do título e fecha no Esc, devolvendo o foco', async () => {
    montar()
    const abrir = screen.getByRole('button', { name: 'Abrir' })
    await userEvent.click(abrir)
    const dialogo = await screen.findByRole('dialog', { name: 'Nova candidatura' })
    expect(dialogo).toHaveAttribute('open')

    fireEvent(dialogo, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(abrir).toHaveFocus()
  })

  it('devolve o foco à origem mesmo quando o clique não deu foco a ela', async () => {
    montar()
    const origem = screen.getByRole('button', { name: 'Abrir' })
    expect(document.body).toHaveFocus()
    act(() => useTela.getState().abrir({ tipo: 'candidatura', id: loja.candidaturas[0].id }, origem))
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(origem).toHaveFocus()
  })

  it('fecha ao clicar fora', async () => {
    montar()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    await userEvent.click(screen.getByTestId('veu'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('abre o detalhe da candidatura como painel', async () => {
    montar()
    const { id, empresa } = loja.candidaturas[0]
    act(() => useTela.getState().abrir({ tipo: 'candidatura', id }))
    expect(await screen.findByRole('dialog', { name: empresa })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('aviso', () => {
  it('com um modal aberto, fica dentro dele, porque o resto da página está inerte', async () => {
    montar()
    const { id, etapa } = loja.candidaturas[0]
    act(() => useTela.getState().abrir({ tipo: 'candidatura', id }))
    act(() => useLoja.getState().mover(id, etapa === 'oferta' ? 'final' : 'oferta'))
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toContainElement(screen.getByRole('status', { hidden: true }))

    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(dialogo).not.toBeInTheDocument())
    expect(screen.getByRole('status', { hidden: true })).toBeInTheDocument()
  })

  it('mostra o aviso e desfaz a ação', async () => {
    montar()
    const { id, etapa } = loja.candidaturas[0]
    const destino = etapa === 'oferta' ? 'final' : 'oferta'
    act(() => useLoja.getState().mover(id, destino))
    expect(screen.getByRole('status', { hidden: true })).toHaveTextContent(loja.candidaturas[0].empresa)

    await userEvent.click(screen.getByRole('button', { name: 'Desfazer', hidden: true }))
    expect(useLoja.getState().candidaturas[0].etapa).toBe(etapa)
    await waitFor(() => expect(screen.queryByRole('status', { hidden: true })).not.toBeInTheDocument())
  })
})
