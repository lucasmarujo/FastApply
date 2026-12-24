// Os comandos do robô carregam o .env da pasta em que rodam: node --test env.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { exec } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const AQUI = fileURLToPath(new URL('.', import.meta.url))
const executar = promisify(exec)
const raiz = mkdtempSync(join(tmpdir(), 'robo-env-'))
after(() => rmSync(raiz, { recursive: true, force: true }))

const comandosNode = (doc) => readFileSync(join(AQUI, doc), 'utf8').match(/^node .+$/gm) ?? []
const doReadme = comandosNode('README.md').find((comando) => comando.includes('candidatar.mjs envios'))

// Só leitura, sem rede: cada um imprime algo que diz de qual pasta leu.
const COMANDOS = [doReadme, 'npm run --silent buscar -- dia 2026-01-01', 'npm run --silent candidatar -- envios', 'npm run --silent camaleao -- pdf acme']

/** Uma cópia do robô, para não ler nem tocar no .env e nos dados de quem roda o teste. */
function copiaDoRobo(nome, { comEnv }) {
  const robo = join(raiz, nome)
  for (const item of ['package.json', 'vagas', 'curriculo']) cpSync(join(AQUI, item), join(robo, item), { recursive: true })
  for (const pasta of ['do-arquivo', 'do-ambiente']) {
    mkdirSync(join(robo, pasta, 'dias'), { recursive: true })
    mkdirSync(join(robo, pasta, 'acme'))
    for (const arquivo of ['envios.json', 'dias/2026-01-01.json']) writeFileSync(join(robo, pasta, arquivo), JSON.stringify([pasta]))
    writeFileSync(join(robo, pasta, 'acme', 'Resume.pdf'), '')
  }
  if (comEnv) writeFileSync(join(robo, '.env'), 'VAGAS_DIR=./do-arquivo\nCURRICULO_PDF_DIR=./do-arquivo\n')
  return robo
}

async function conferir(robo, ambiente, esperada) {
  const { VAGAS_DIR, CURRICULO_PDF_DIR, CURRICULO_PDF_NOME, ...env } = process.env
  await Promise.all(
    COMANDOS.map(async (comando) => {
      const { stdout } = await executar(comando, { cwd: robo, env: { ...env, ...ambiente } })
      assert.match(stdout, new RegExp(esperada), comando)
    }),
  )
}

const AMBIENTE = { VAGAS_DIR: './do-ambiente', CURRICULO_PDF_DIR: './do-ambiente' }

test('com .env: os comandos usam as pastas do arquivo', () => conferir(copiaDoRobo('com', { comEnv: true }), {}, 'do-arquivo'))

test('sem .env: os comandos funcionam com as variáveis do ambiente', () => conferir(copiaDoRobo('sem', { comEnv: false }), AMBIENTE, 'do-ambiente'))

test('no ambiente e no .env: vale o do ambiente', () => conferir(copiaDoRobo('os-dois', { comEnv: true }), AMBIENTE, 'do-ambiente'))

test('README e AGENTS.md: todo comando do robô carrega o .env', () => {
  for (const doc of ['README.md', 'AGENTS.md']) {
    const comandos = comandosNode(doc)
    assert.ok(comandos.length, doc)
    for (const comando of comandos) assert.match(comando, /^node --env-file-if-exists=\.env /, `${doc}: ${comando}`)
  }
})
