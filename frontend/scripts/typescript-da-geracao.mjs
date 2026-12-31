// O openapi-typescript usa a API JavaScript do TypeScript, que o 7 não tem. Só na geração dos tipos, ele recebe o 5.
// shortcut: desvio do import, até o openapi-typescript aceitar o TypeScript 7. Aí, apague este arquivo e o overrides.
import { registerHooks } from 'node:module'

registerHooks({ resolve: (nome, contexto, seguir) => seguir(nome === 'typescript' ? 'typescript5' : nome, contexto) })
