import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { validarDemonstracaoNoBuild } from './src/config'

export default defineConfig(({ command, mode }) => {
  const root = fileURLToPath(new URL('.', import.meta.url))
  const env: Record<string, string | undefined> = { ...loadEnv(mode, root, ''), ...process.env }
  validarDemonstracaoNoBuild(command, env)
  const proxyTarget = env.API_PROXY_ALVO || 'http://localhost:8080'

  return {
    base: './',
    plugins: [react(), tailwindcss()],
    server: {
      // changeOrigin: false keeps the browser's localhost Host, which the fake Discord requires.
      proxy: { '/v1': { target: proxyTarget, changeOrigin: false } },
    },
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    test: { environment: 'jsdom', globals: true, setupFiles: './src/testes.setup.ts' },
  }
})
