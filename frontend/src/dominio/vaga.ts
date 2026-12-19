import type { Candidatura, Plataforma } from './tipos'

const noGoogle = (site: string) => (texto: string) => `https://www.google.com/search?q=${encodeURIComponent(`site:${site} ${texto}`)}`

const BUSCA: Record<Plataforma, (texto: string) => string> = {
  LinkedIn: (texto) => `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(texto)}`,
  Gupy: (texto) => `https://portal.gupy.io/job-search/term=${encodeURIComponent(texto)}`,
  Ashby: noGoogle('jobs.ashbyhq.com'),
  Greenhouse: noGoogle('greenhouse.io'),
  Lever: noGoogle('jobs.lever.co'),
}

/** Onde achar a vaga. A API ainda não guarda o link dela, então isto busca por empresa e cargo no site em que ela está. */
export const enderecoDaVaga = ({ empresa, cargo, plataforma }: Pick<Candidatura, 'empresa' | 'cargo' | 'plataforma'>) =>
  BUSCA[plataforma](`${empresa} ${cargo}`)
