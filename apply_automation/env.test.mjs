import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const comandos = ['npm run --silent buscar -- dia 2026-01-01', 'npm run --silent candidatar -- envios', 'npm run --silent camaleao -- pdf acme']

const ambiente = { VAGAS_DIR: './do-ambiente', CURRICULO_PDF_DIR: './do-ambiente' }

test('README e AGENTS mostram comandos diretos que carregam o .env', () => {
  for (const doc of ['README.md', 'AGENTS.md']) {
    const texto = readFileSync(new URL(doc, import.meta.url), 'utf8')
    const linhas = texto.match(/^node .+$/gm) ?? []
    assert.ok(linhas.length, doc)
    for (const linha of linhas) assert.match(linha, /^node --env-file-if-exists=\.env /, `${doc}: ${linha}`)
  }
})

for (const { nome, arquivo, variaveis, pasta } of [
  { nome: 'com .env', arquivo: true, variaveis: {}, pasta: 'do-arquivo' },
  { nome: 'sem .env', arquivo: false, variaveis: ambiente, pasta: 'do-ambiente' },
  { nome: 'ambiente e .env', arquivo: true, variaveis: ambiente, pasta: 'do-ambiente' },
]) {
  test(`${nome}: os comandos do robô usam ${pasta}`, (t) => {
    const cwd = mkdtempSync(join(tmpdir(), 'robo-env-'))
    t.after(() => rmSync(cwd, { recursive: true, force: true }))

    for (const item of ['package.json', 'vagas', 'curriculo']) {
      cpSync(new URL(item, import.meta.url), join(cwd, item), { recursive: true })
    }
    for (const origem of ['do-arquivo', 'do-ambiente']) {
      const base = join(cwd, origem)
      mkdirSync(join(base, 'dias'), { recursive: true })
      mkdirSync(join(base, 'acme'))
      writeFileSync(join(base, 'envios.json'), JSON.stringify([origem]))
      writeFileSync(join(base, 'dias', '2026-01-01.json'), JSON.stringify([origem]))
      writeFileSync(join(base, 'acme', 'Resume.pdf'), '')
    }
    if (arquivo) writeFileSync(join(cwd, '.env'), 'VAGAS_DIR=./do-arquivo\nCURRICULO_PDF_DIR=./do-arquivo\n')

    const { VAGAS_DIR, CURRICULO_PDF_DIR, CURRICULO_PDF_NOME, ...env } = process.env
    const readme = readFileSync(new URL('README.md', import.meta.url), 'utf8')
    const comandoDireto = readme.split(/\r?\n/).find((linha) => linha.startsWith('node ') && linha.endsWith('candidatar.mjs envios'))
    assert.ok(comandoDireto)
    if (!arquivo) {
      const stdout = execSync('node --env-file-if-exists=.env -e "import(\'./vagas/candidatar.mjs\').then(m => console.log(m.DIR))"', {
        cwd,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      assert.equal(stdout.trim(), '/dados/vagas')
    }
    for (const comando of [comandoDireto, ...comandos]) {
      const stdout = execSync(comando, { cwd, env: { ...env, ...variaveis }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      assert.ok(stdout.includes(pasta), `${comando}: ${stdout}`)
    }
  })
}
