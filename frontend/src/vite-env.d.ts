/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEMONSTRACAO?: string
  readonly VITE_API_ENDERECO?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
