import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { domMax, LazyMotion } from 'motion/react'
import { useState } from 'react'
import { Avisos } from '@/componentes/Avisos'
import { LimiteModal, Modais } from '@/componentes/Modais'
import { iniciarDemonstracao } from '@/dados/exemplo'
import { useLoja } from '@/estado/loja'
import { useTela } from '@/estado/tela'

iniciarDemonstracao()
const loja = useLoja.getState()
const tela = useTela.getState()
let falharImportacao = false

function ConteudoImportado() {
  if (falharImportacao) throw new Error('chunk indisponível')
  return <p>Modal carregado</p>
}

function TesteFalhaImportacao() {
  const [chave, setChave] = useState(0)
  return (
    <LimiteModal
      key={chave}
      tentar={() => {
        falharImportacao = false
        setChave((valor) => valor + 1)
      }}
    >
      <ConteudoImportado />
    </LimiteModal>
  )
}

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
  // A largura do desktop. As folhas do mobile estão em mobile.test.tsx.
  window.matchMedia = ((media: string) => ({
    matches: media.includes('min-width'),
    media,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
})
beforeEach(() => {
  falharImportacao = false
  useLoja.setState(loja, true)
  useTela.setState(tela, true)
})

describe('modais', () => {
  it('recupera falha de importação com Tentar de novo', async () => {
    falharImportacao = true
    render(<TesteFalhaImportacao />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abrir este modal')
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Modal carregado')).toBeInTheDocument()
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
    await userEvent.click(await screen.findByRole('button', { name: 'Fechar' }))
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
    act(() => useTela.getState().fechar())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

describe('aviso', () => {
  it('com um modal aberto, fica dentro dele, porque o resto da página está inerte', async () => {
    montar()
    const { id, etapa } = loja.candidaturas[0]
    act(() => useTela.getState().abrir({ tipo: 'candidatura', id }))
    await act(async () => {
      await useLoja.getState().mover(id, etapa === 'oferta' ? 'final' : 'oferta')
    })
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getAllByRole('status', { hidden: true }).length).toBeGreaterThan(0)

    act(() => useTela.getState().fechar())
    await waitFor(() => expect(dialogo).not.toBeInTheDocument())
    expect(screen.getByRole('status', { hidden: true })).toBeInTheDocument()
  })

  it('mostra o aviso e desfaz a ação', async () => {
    montar()
    const { id, etapa } = loja.candidaturas[0]
    const destino = etapa === 'oferta' ? 'final' : 'oferta'
    await act(async () => {
      await useLoja.getState().mover(id, destino)
    })
    expect(screen.getByRole('status', { hidden: true })).toHaveTextContent(loja.candidaturas[0].empresa)

    await userEvent.click(screen.getByRole('button', { name: 'Desfazer', hidden: true }))
    expect(useLoja.getState().candidaturas[0].etapa).toBe(etapa)
    await waitFor(() => expect(screen.getByRole('status', { hidden: true })).toHaveTextContent('Ação desfeita'))
    expect(screen.queryByRole('button', { name: 'Desfazer', hidden: true })).not.toBeInTheDocument()
  })
})
