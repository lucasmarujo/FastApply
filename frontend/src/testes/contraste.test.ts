import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SRC = join(__dirname, '..')
const css = readFileSync(join(SRC, 'index.css'), 'utf8')

const variavel = (nome: string) => {
  const valor = css.match(new RegExp(`--${nome}:\\s*([^;]+);`))?.[1].trim()
  if (!valor) throw new Error(`--${nome} não está em index.css`)
  return valor
}
/** O lado claro de light-dark(claro, escuro), ou o valor puro. */
const claro = (nome: string): string => {
  const valor = variavel(nome)
  const referencia = valor.match(/^light-dark\(var\(--([\w-]+)\)/)?.[1]
  return referencia ? claro(referencia) : (valor.match(/^light-dark\((#[0-9a-f]{6})/i)?.[1] ?? valor)
}

const luminancia = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contraste = (a: string, b: string) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const FUNDOS_CLAROS = ['superficie-cartao', 'superficie-fundo', 'superficie-elevada'].map(claro)

describe('contraste do tema claro', () => {
  test.each([
    ['tom-ciano', 'marca-ciano-chip'],
    ['tom-violeta', 'marca-violeta-fundo'],
    ['tom-rosa', 'marca-rosa-fundo'],
    ['tom-lima', 'marca-lima-fundo'],
    ['tom-verde', 'status-verde-fundo'],
    ['tom-coral', null],
    ['tom-amarelo', null],
  ])('%s tem AA (4,5:1) sobre os fundos claros', (tom, fundoDaCor) => {
    const fundos = fundoDaCor ? [...FUNDOS_CLAROS, claro(fundoDaCor)] : FUNDOS_CLAROS
    for (const fundo of fundos) expect(contraste(variavel(tom), fundo)).toBeGreaterThanOrEqual(4.5)
  })

  test.each(['etapa-recusada', 'marca-ciano-medio', 'barra-ciano-hover', 'progresso-ciano'])('%s (ponto e barra) tem 3:1 sobre os fundos claros', (cor) => {
    for (const fundo of FUNDOS_CLAROS) expect(contraste(claro(cor), fundo)).toBeGreaterThanOrEqual(3)
  })

  test('as telas não usam cor em hexadecimal fora de index.css', () => {
    const arquivos = (dir: string): string[] =>
      readdirSync(dir).flatMap((nome) => {
        const caminho = join(dir, nome)
        return statSync(caminho).isDirectory() ? arquivos(caminho) : /\.tsx?$/.test(nome) && !nome.includes('.test.') ? [caminho] : []
      })
    // A máscara do bichinho (preto e branco recortam) e o medidor do Perfil (sempre no bloco amarelo) estão justificados no código.
    const permitidos = ['Pet.tsx', 'Perfil.tsx']
    const soltos = arquivos(SRC)
      .filter((f) => !permitidos.some((p) => f.endsWith(p)))
      .filter((f) => /['"`[(,\s]#[0-9a-f]{3,8}\b/i.test(readFileSync(f, 'utf8')))
    expect(soltos).toEqual([])
  })
})
