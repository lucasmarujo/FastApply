import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
const matcherDaHome = config.headers.find(({ source }) => new RegExp(`^${source}$`).test('/'))
const csp = matcherDaHome?.headers.find(({ key }) => key.toLowerCase() === 'content-security-policy')?.value
const scripts = csp?.split(';').map((diretiva) => diretiva.trim().split(/\s+/))
const scriptSrc = scripts?.find(([nome]) => nome === 'script-src')

if (!scriptSrc || scripts.some(([nome]) => nome === 'script-src-elem' || nome === 'script-src-attr')) {
  throw new Error('A CSP da home deve controlar JavaScript exclusivamente por script-src.')
}

const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(([, atributos]) => !/\ssrc\s*=/i.test(atributos))
const hashes = inline.map(([, , corpo]) => `'sha256-${createHash('sha256').update(corpo).digest('base64')}'`)
const origens = scriptSrc.slice(1)
if (hashes.length !== 1 || origens.length !== 2 || !origens.includes("'self'") || !origens.includes(hashes[0])) {
  throw new Error('script-src deve permitir apenas a origem do portal e o hash do bootstrap de tema no HTML compilado.')
}
