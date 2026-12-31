import { create } from 'zustand'
import { type ApplicationFilters, changeApplicationStage, createApplication, getApplication, listApplications, undoApplicationStage } from '@/api/applications'
import { ApiError, rateLimitMessage, retryAfter } from '@/api/cliente'
import { TEXTO_INDISPONIVEL } from '@/config'
import { type Candidatura, type Entrevista, type Etapa, NOME_ETAPA, type Pendencia, type Perfil, type Plataforma, type Vaga } from '@/dominio/tipos'

export const META_DO_DIA = 20
export const TETO_DO_DIA = 30
export const CHAVE_PERFIL_LEGADO = 'fastapply:perfil'
export const CHAVE_PERFIL_DEMONSTRACAO = 'fastapply:perfil:demo'
export const PERFIL_VAZIO: Perfil = { nome: '', cargo: '', tex: '' }

export type Aviso = { texto: string; desfazer?: () => void | Promise<void>; alerta?: boolean }
export type Recado = { id: number; de: 'pessoa' | 'mentor'; texto: string }
export type NovaCandidatura = { empresa: string; cargo: string; plataforma: Plataforma }
export type DadosDaDemonstracao = {
  candidaturas: Candidatura[]
  entrevistas: Entrevista[]
  fila: Vaga[]
  pendencias: Pendencia[]
}

/** Chave do perfil da conta atual. A chave antiga nunca é lida automaticamente. */
export const chaveDoPerfil = (contaId: string | null, demonstracao: boolean): string | null => {
  if (demonstracao) return CHAVE_PERFIL_DEMONSTRACAO
  return contaId ? `fastapply:perfil:${contaId}` : null
}

function lerPerfilDaChave(chave: string): Perfil | null {
  try {
    const salvo: unknown = JSON.parse(localStorage.getItem(chave) ?? 'null')
    if (typeof salvo !== 'object' || salvo === null) return null
    const campos = salvo as Record<string, unknown>
    const texto = (campo: keyof Perfil) => (typeof campos[campo] === 'string' ? (campos[campo] as string) : '')
    return { nome: texto('nome'), cargo: texto('cargo'), tex: texto('tex') }
  } catch {
    return null
  }
}

export function lerPerfilSalvo(contaId: string | null, demonstracao: boolean): Perfil | null {
  const chave = chaveDoPerfil(contaId, demonstracao)
  return chave ? lerPerfilDaChave(chave) : null
}

/** Somente o fluxo explícito de importação usa esta leitura. A chave nunca é apagada. */
export function lerPerfilLegado(): Perfil | null {
  return lerPerfilDaChave(CHAVE_PERFIL_LEGADO)
}

function gravarPerfil(chave: string, perfil: Perfil): boolean {
  try {
    localStorage.setItem(chave, JSON.stringify(perfil))
    return true
  } catch {
    return false
  }
}

let sequencia = 0
const novoId = (prefixo: string) => `${prefixo}-${Date.now()}-${sequencia++}`

function novaCandidatura(dados: NovaCandidatura & Partial<Candidatura>): Candidatura {
  const agora = Date.now()
  return {
    aderencia: 7,
    salario: null,
    palavras: [],
    peloRobo: false,
    arquivada: false,
    notas: '',
    ...dados,
    id: novoId('c'),
    etapa: 'enviada',
    enviadaEm: agora,
    atualizadaEm: agora,
    historico: [{ etapa: 'enviada', em: agora }],
  }
}

type Loja = {
  candidaturas: Candidatura[]
  encontradas: Candidatura[]
  /** Candidaturas com mudança de etapa em andamento na API. */
  movendo: string[]
  listaCandidaturas: { estado: 'inicial' | 'carregando' | 'erro' | 'pronta'; total: number; totalPaginas: number }
  entrevistas: Entrevista[]
  fila: Vaga[]
  pendencias: Pendencia[]
  perfil: Perfil
  recados: Recado[]
  roboLigado: boolean
  aviso: Aviso | null
  demonstracao: boolean
  contaId: string | null
  iniciarDemonstracao(dados: DadosDaDemonstracao, perfilExemplo?: Perfil): void
  definirConta(contaId: string | null): void
  limpar(): void
  importarPerfilLegado(): Perfil | null
  listarCandidaturas(filtros: ApplicationFilters): Promise<void>
  buscarCandidaturas(busca: string, pedido: AbortSignal): Promise<void>
  cancelarListagem(): void
  mover(id: string, etapa: Etapa): Promise<boolean>
  anotar(id: string, notas: string): void
  adicionar(nova: NovaCandidatura, chave?: string): Promise<boolean>
  arquivar(ids: string[]): void
  enviarVaga(id: string, peloRobo?: boolean): void
  pularVaga(id: string): void
  concluirPendencia(id: string): void
  alternarRobo(ligado: boolean): void
  salvarPerfil(mudanca: Partial<Perfil>): void
  adicionarRecado(de: Recado['de'], texto: string): void
  avisar(aviso: Aviso | null): void
}

const LIMITE_DA_BUSCA = 20
// A janela do limite da API é de um minuto. Acima disso não esperamos sozinhos: tentar antes do prazo falharia de novo.
const TETO_DA_ESPERA_S = 60

const limitado = (erro: unknown): erro is ApiError => erro instanceof ApiError && erro.status === 429
const avisoDeLimite = (erro: ApiError): Aviso => ({
  texto: rateLimitMessage(erro),
  alerta: true,
})

const esperar = (ms: number, sinal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const relogio = setTimeout(resolve, ms)
    sinal.addEventListener(
      'abort',
      () => {
        clearTimeout(relogio)
        resolve()
      },
      { once: true },
    )
  })

/** Só leitura: depois de um 429, espera o Retry-After e tenta uma única vez. Escrita nunca se repete sozinha. */
async function listarComNovaTentativa(filtros: ApplicationFilters, signal: AbortSignal, aoEsperar?: (erro: ApiError) => void) {
  try {
    return await listApplications(filtros, { signal })
  } catch (erro) {
    if (signal.aborted || !limitado(erro) || retryAfter(erro) > TETO_DA_ESPERA_S) throw erro
    aoEsperar?.(erro)
    await esperar(retryAfter(erro) * 1000, signal)
    signal.throwIfAborted()
    return listApplications(filtros, { signal })
  }
}

/** A lista da tela vem primeiro. O resultado da busca cobre as candidaturas de outras páginas. */
export const acharCandidatura = ({ candidaturas, encontradas }: Pick<Loja, 'candidaturas' | 'encontradas'>, id: string) =>
  candidaturas.find((c) => c.id === id) ?? encontradas.find((c) => c.id === id)

const LISTA_INICIAL = { estado: 'inicial', total: 0, totalPaginas: 0 } as const
const SEM_DADOS = {
  candidaturas: [] as Candidatura[],
  encontradas: [] as Candidatura[],
  movendo: [] as string[],
  listaCandidaturas: LISTA_INICIAL,
  entrevistas: [] as Entrevista[],
  fila: [] as Vaga[],
  pendencias: [] as Pendencia[],
  recados: [] as Recado[],
}

let escopoConta = new AbortController()
let consulta: AbortController | undefined
let filtrosAtuais: ApplicationFilters | undefined

function reiniciarCandidaturas() {
  escopoConta.abort()
  escopoConta = new AbortController()
  consulta?.abort()
  filtrosAtuais = undefined
}

export const useLoja = create<Loja>((set, get) => ({
  ...SEM_DADOS,
  perfil: PERFIL_VAZIO,
  roboLigado: false,
  aviso: null,
  demonstracao: false,
  contaId: null,

  iniciarDemonstracao(dados, perfilExemplo) {
    reiniciarCandidaturas()
    const perfil = lerPerfilSalvo(null, true) ?? perfilExemplo ?? PERFIL_VAZIO
    set({ ...dados, movendo: [], listaCandidaturas: LISTA_INICIAL, perfil, recados: [], roboLigado: true, aviso: null, demonstracao: true, contaId: null })
  },

  definirConta(contaId) {
    if (get().contaId !== contaId || get().demonstracao) {
      reiniciarCandidaturas()
      set({ ...SEM_DADOS, aviso: null })
    }
    const perfil = lerPerfilSalvo(contaId, false) ?? PERFIL_VAZIO
    set({ perfil, contaId, demonstracao: false, roboLigado: false })
  },

  limpar() {
    reiniciarCandidaturas()
    set({ ...SEM_DADOS, perfil: PERFIL_VAZIO, roboLigado: false, aviso: null, demonstracao: false, contaId: null })
  },

  importarPerfilLegado() {
    if (!get().demonstracao) {
      const chave = chaveDoPerfil(get().contaId, false)
      if (!chave) {
        set({ aviso: { texto: 'Entre para importar o perfil' } })
        return null
      }
      const legado = lerPerfilLegado()
      if (!legado) {
        set({ aviso: { texto: 'Nenhum perfil salvo neste navegador' } })
        return null
      }
      const salvo = gravarPerfil(chave, legado)
      set({ perfil: legado, aviso: { texto: salvo ? 'Perfil importado' : 'Este navegador não deixou salvar' } })
      return salvo ? legado : null
    }
    return null
  },

  async listarCandidaturas(filtros) {
    if (!get().contaId || get().demonstracao) return
    const mesmaConsulta = JSON.stringify(filtrosAtuais) === JSON.stringify(filtros)
    filtrosAtuais = filtros
    consulta?.abort()
    const pedido = new AbortController()
    consulta = pedido
    const atualizacao = mesmaConsulta && get().listaCandidaturas.estado === 'pronta'
    if (!atualizacao) {
      set({ listaCandidaturas: { ...get().listaCandidaturas, estado: 'carregando' } })
    }
    try {
      // Numa atualização a lista já está na tela: o aviso só aparece se a nova tentativa também falhar, para não tirar o "Desfazer".
      const { dados, total, totalPaginas } = await listarComNovaTentativa(filtros, pedido.signal, (erro) => {
        if (!atualizacao) set({ aviso: avisoDeLimite(erro) })
      })
      if (!Array.isArray(dados) || typeof total !== 'number' || typeof totalPaginas !== 'number') throw new Error('Resposta inválida da API')
      if (!pedido.signal.aborted) set({ candidaturas: dados, listaCandidaturas: { estado: 'pronta', total, totalPaginas } })
    } catch (erro) {
      if (!pedido.signal.aborted) {
        if (mesmaConsulta && get().listaCandidaturas.estado === 'pronta') {
          set({ aviso: limitado(erro) ? avisoDeLimite(erro) : { texto: 'Não foi possível atualizar as candidaturas. Tente de novo.' } })
        } else {
          set({ candidaturas: [], listaCandidaturas: { estado: 'erro', total: 0, totalPaginas: 0 } })
          if (limitado(erro)) set({ aviso: avisoDeLimite(erro) })
        }
      }
    }
  },

  async buscarCandidaturas(busca, pedido) {
    if (!get().contaId || get().demonstracao) return
    const { signal: conta } = escopoConta
    const cancelamento = new AbortController()
    const cancelar = () => cancelamento.abort()
    pedido.addEventListener('abort', cancelar, { once: true })
    conta.addEventListener('abort', cancelar, { once: true })
    try {
      const { dados } = await listarComNovaTentativa({ busca, pagina: 1, limite: LIMITE_DA_BUSCA }, cancelamento.signal, (erro) =>
        set({ aviso: avisoDeLimite(erro) }),
      )
      if (!Array.isArray(dados)) throw new Error('Resposta inválida da API')
      if (!pedido.aborted && !conta.aborted) set({ encontradas: dados })
    } catch (erro) {
      if (!pedido.aborted && !conta.aborted)
        set({ aviso: limitado(erro) ? avisoDeLimite(erro) : { texto: 'Não foi possível buscar as candidaturas. Tente de novo.' } })
    } finally {
      conta.removeEventListener('abort', cancelar)
    }
  },

  cancelarListagem: () => consulta?.abort(),

  async mover(id, etapa) {
    const antes = acharCandidatura(get(), id)
    if (!antes || antes.etapa === etapa) return false
    const trocar = (nova: Candidatura) => {
      const trocarEm = (lista: Candidatura[]) => lista.map((c) => (c.id === id ? nova : c))
      set(({ candidaturas, encontradas }) => ({ candidaturas: trocarEm(candidaturas), encontradas: trocarEm(encontradas) }))
    }
    if (!get().demonstracao) {
      if (!get().contaId || get().movendo.includes(id)) return false
      const { signal } = escopoConta
      const atualizar = () => {
        if (!signal.aborted && filtrosAtuais) void get().listarCandidaturas(filtrosAtuais)
      }
      const ocupar = () => set(({ movendo }) => ({ movendo: [...movendo, id] }))
      const liberar = () =>
        set(({ movendo }) => ({
          movendo: movendo.filter((outro) => outro !== id),
        }))
      ocupar()
      try {
        const nova = await changeApplicationStage(id, etapa, antes.atualizadaEm, { signal })
        if (signal.aborted) return false
        trocar(nova)
        const ultima = nova.historico.at(-1)
        const desfazer =
          ultima && nova.historico.length > antes.historico.length
            ? async () => {
                if (signal.aborted || get().movendo.includes(id)) return
                ocupar()
                set({ aviso: { texto: 'Desfazendo…' } })
                let bloqueado = false
                try {
                  const restaurada = await undoApplicationStage(id, ultima.em, { signal })
                  if (signal.aborted) return
                  trocar(restaurada)
                  set({ aviso: { texto: 'Ação desfeita' } })
                } catch (erro) {
                  bloqueado = limitado(erro)
                  if (!signal.aborted)
                    set({ aviso: limitado(erro) ? { ...avisoDeLimite(erro), desfazer } : { texto: 'Não foi possível desfazer a mudança de etapa.' } })
                } finally {
                  if (!signal.aborted) liberar()
                  if (!bloqueado) atualizar()
                }
              }
            : undefined
        set({ aviso: { texto: `${antes.empresa}: ${NOME_ETAPA[etapa]}`, desfazer } })
        atualizar()
        return true
      } catch (erro) {
        if (!signal.aborted) {
          // Bloqueado pelo limite, nada mudou no servidor: reler a lista só apagaria o aviso.
          if (limitado(erro)) {
            set({ aviso: avisoDeLimite(erro) })
            return false
          }
          const mudou = erro instanceof ApiError && erro.status === 409
          set({ aviso: { texto: mudou ? 'A candidatura mudou. Confira a etapa atualizada.' : 'Não foi possível mudar a etapa. Tente de novo.' } })
          atualizar()
          if (mudou && !get().candidaturas.some((c) => c.id === id)) void getApplication(id, { signal }).then(trocar, () => undefined)
        }
        return false
      } finally {
        if (!signal.aborted) liberar()
      }
    }
    const agora = Date.now()
    trocar({ ...antes, etapa, atualizadaEm: agora, historico: [...antes.historico, { etapa, em: agora }] })
    set({ aviso: { texto: `${antes.empresa}: ${NOME_ETAPA[etapa]}`, desfazer: () => trocar(antes) } })
    return true
  },

  anotar(id, notas) {
    if (!get().demonstracao) return set({ aviso: { texto: TEXTO_INDISPONIVEL } })
    set(({ candidaturas }) => ({ candidaturas: candidaturas.map((c) => (c.id === id ? { ...c, notas } : c)) }))
  },

  async adicionar(nova, chave) {
    if (!get().demonstracao) {
      if (!get().contaId || !chave) return false
      const { signal } = escopoConta
      const salva = await createApplication(nova, { idempotencyKey: chave, signal })
      if (signal.aborted) return false
      set({ aviso: { texto: `${salva.empresa} adicionada` } })
      if (filtrosAtuais) void get().listarCandidaturas(filtrosAtuais)
      return true
    }
    set(({ candidaturas }) => ({ candidaturas: [novaCandidatura(nova), ...candidaturas], aviso: { texto: `${nova.empresa} adicionada` } }))
    return true
  },

  arquivar(ids) {
    if (!get().demonstracao) return set({ aviso: { texto: TEXTO_INDISPONIVEL } })
    const alvo = new Set(ids)
    const marcar = (arquivada: boolean) => set(({ candidaturas }) => ({ candidaturas: candidaturas.map((c) => (alvo.has(c.id) ? { ...c, arquivada } : c)) }))
    marcar(true)
    set({ aviso: { texto: ids.length === 1 ? 'Candidatura arquivada' : `${ids.length} arquivadas`, desfazer: () => marcar(false) } })
  },

  enviarVaga(id, peloRobo = false) {
    if (!get().demonstracao) return set({ aviso: { texto: TEXTO_INDISPONIVEL } })
    const vaga = get().fila.find((v) => v.id === id)
    if (!vaga) return
    const { motivo: _motivo, ...dados } = vaga
    set(({ fila, candidaturas }) => ({
      fila: fila.filter((v) => v.id !== id),
      candidaturas: [novaCandidatura({ ...dados, peloRobo: true }), ...candidaturas],
      aviso: { texto: peloRobo ? `Robô enviou: ${vaga.empresa}` : `Enviada: ${vaga.empresa}` },
    }))
  },

  pularVaga(id) {
    if (!get().demonstracao) return set({ aviso: { texto: TEXTO_INDISPONIVEL } })
    const { fila } = get()
    const indice = fila.findIndex((v) => v.id === id)
    if (indice < 0) return
    const vaga = fila[indice]
    set({
      fila: fila.filter((v) => v.id !== id),
      aviso: {
        texto: `${vaga.empresa} pulada`,
        desfazer: () => set(({ fila: atual }) => ({ fila: atual.toSpliced(Math.min(indice, atual.length), 0, vaga) })),
      },
    })
  },

  concluirPendencia(id) {
    if (!get().demonstracao) return set({ aviso: { texto: TEXTO_INDISPONIVEL } })
    const pendencia = get().pendencias.find((p) => p.id === id)
    if (!pendencia) return
    const { empresa, cargo, plataforma, aderencia } = pendencia
    set(({ pendencias, candidaturas }) => ({
      pendencias: pendencias.filter((p) => p.id !== id),
      candidaturas: [novaCandidatura({ empresa, cargo, plataforma, aderencia }), ...candidaturas],
      aviso: { texto: `${empresa} concluída` },
    }))
  },

  alternarRobo(ligado) {
    if (!get().demonstracao) return set({ roboLigado: false, aviso: { texto: TEXTO_INDISPONIVEL } })
    set({ roboLigado: ligado })
  },

  salvarPerfil(mudanca) {
    const { contaId, demonstracao } = get()
    const chave = chaveDoPerfil(contaId, demonstracao)
    const perfil = { ...get().perfil, ...mudanca }
    if (!chave) {
      set({ aviso: { texto: 'Entre para salvar o perfil' } })
      return
    }
    set({ perfil, aviso: { texto: gravarPerfil(chave, perfil) ? 'Perfil salvo' : 'Este navegador não deixou salvar' } })
  },

  adicionarRecado(de, texto) {
    if (!get().demonstracao) return set({ aviso: { texto: TEXTO_INDISPONIVEL } })
    set(({ recados }) => ({ recados: [...recados, { id: sequencia++, de, texto }] }))
  },

  avisar: (aviso) => set({ aviso }),
}))
