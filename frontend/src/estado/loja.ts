import { create } from 'zustand'
import { TEXTO_INDISPONIVEL } from '@/config'
import { type Candidatura, type Entrevista, type Etapa, NOME_ETAPA, type Pendencia, type Perfil, type Plataforma, type Vaga } from '@/dominio/tipos'

export const META_DO_DIA = 20
export const TETO_DO_DIA = 30
export const CHAVE_PERFIL_LEGADO = 'fastapply:perfil'
export const CHAVE_PERFIL_DEMONSTRACAO = 'fastapply:perfil:demo'
export const PERFIL_VAZIO: Perfil = { nome: '', cargo: '', tex: '' }

export type Aviso = { texto: string; desfazer?: () => void }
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
  mover(id: string, etapa: Etapa): void
  anotar(id: string, notas: string): void
  adicionar(nova: NovaCandidatura): void
  arquivar(ids: string[]): void
  enviarVaga(id: string, peloRobo?: boolean): void
  pularVaga(id: string): void
  concluirPendencia(id: string): void
  alternarRobo(ligado: boolean): void
  salvarPerfil(mudanca: Partial<Perfil>): void
  adicionarRecado(de: Recado['de'], texto: string): void
  avisar(aviso: Aviso | null): void
}

const SEM_DADOS = {
  candidaturas: [] as Candidatura[],
  entrevistas: [] as Entrevista[],
  fila: [] as Vaga[],
  pendencias: [] as Pendencia[],
  recados: [] as Recado[],
}

export const useLoja = create<Loja>((set, get) => ({
  ...SEM_DADOS,
  perfil: PERFIL_VAZIO,
  roboLigado: false,
  aviso: null,
  demonstracao: false,
  contaId: null,

  iniciarDemonstracao(dados, perfilExemplo) {
    const perfil = lerPerfilSalvo(null, true) ?? perfilExemplo ?? PERFIL_VAZIO
    set({ ...dados, perfil, recados: [], roboLigado: true, aviso: null, demonstracao: true, contaId: null })
  },

  definirConta(contaId) {
    if (get().contaId !== contaId) set({ ...SEM_DADOS, aviso: null })
    const perfil = lerPerfilSalvo(contaId, false) ?? PERFIL_VAZIO
    set({ perfil, contaId, demonstracao: false, roboLigado: false })
  },

  limpar() {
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

  mover(id, etapa) {
    if (!get().demonstracao) return set({ aviso: { texto: TEXTO_INDISPONIVEL } })
    const antes = get().candidaturas.find((c) => c.id === id)
    if (!antes || antes.etapa === etapa) return
    const agora = Date.now()
    const trocar = (nova: Candidatura) => set(({ candidaturas }) => ({ candidaturas: candidaturas.map((c) => (c.id === id ? nova : c)) }))
    trocar({ ...antes, etapa, atualizadaEm: agora, historico: [...antes.historico, { etapa, em: agora }] })
    set({ aviso: { texto: `${antes.empresa}: ${NOME_ETAPA[etapa]}`, desfazer: () => trocar(antes) } })
  },

  anotar(id, notas) {
    if (!get().demonstracao) return set({ aviso: { texto: TEXTO_INDISPONIVEL } })
    set(({ candidaturas }) => ({ candidaturas: candidaturas.map((c) => (c.id === id ? { ...c, notas } : c)) }))
  },

  adicionar(nova) {
    if (!get().demonstracao) return set({ aviso: { texto: TEXTO_INDISPONIVEL } })
    set(({ candidaturas }) => ({ candidaturas: [novaCandidatura(nova), ...candidaturas], aviso: { texto: `${nova.empresa} adicionada` } }))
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
    const { empresa, cargo, plataforma } = pendencia
    set(({ pendencias, candidaturas }) => ({
      pendencias: pendencias.filter((p) => p.id !== id),
      candidaturas: [novaCandidatura({ empresa, cargo, plataforma }), ...candidaturas],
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
