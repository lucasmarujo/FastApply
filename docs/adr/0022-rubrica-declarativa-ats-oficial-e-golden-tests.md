# ADR-0022 — Rubrica declarativa, ATS oficial e golden tests

- **Status:** Aceita com ressalvas
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q18
- **Correção incorporada:** definição compartilhada não garante cálculo idêntico entre linguagens

## Contexto

O cálculo de ATS/gaps existe hoje só no frontend (`frontend/src/dominio/ats.ts`) e há heurísticas próprias no robô (`curriculo/camaleao.mjs`, `vagas.mjs`). A Issue #13 exige rubrica versionada no repositório e o Mentor precisa receber nota ATS, gaps, critérios e estatísticas do funil, com fallback determinístico. Compartilhar a definição não basta: Go e Node podem divergir por arredondamento, normalização ou interpretação.

## Decisão

1. A rubrica e seus critérios são um **artefato declarativo e versionado no repositório**.
2. O **backend Go** é o dono e a autoridade da nota oficial de ATS/gaps usada pela API, pelo resumo do Mentor e pelo fallback determinístico.
3. O robô consome a mesma versão da rubrica para pré-filtro, montagem do prompt e validação auxiliar da saída do agente; sua nota é auxiliar e **não substitui** a nota oficial do backend.
4. O frontend apenas exibe notas, gaps e critérios vindos da API.
5. Existem **golden tests compartilhados** entre backend e robô, com os mesmos casos de referência, para detectar divergência entre Go e Node.
6. O backend registra a versão da rubrica utilizada em cada avaliação.
7. O robô declara a versão da rubrica aplicada, permitindo verificar compatibilidade com a vigente.

## Consequências

- O artefato da rubrica precisa ser consumível pelo backend e pelo robô e ter versionamento explícito.
- A avaliação do agente local é auxiliar; a nota oficial e o fallback pertencem ao backend.
- Testes de referência devem falhar se backend e robô divergirem para o mesmo caso/versão de rubrica.
- O resumo enviado ao Mentor não carrega dados pessoais, conforme a [ADR-0018](0018-mentor-provedores-configuracao-e-limites.md).

## Ressalvas

- O caminho exato do artefato, o formato declarativo e os casos de referência serão definidos no card de IA local/rubrica.
- Este ADR não altera o cálculo atual do frontend/robô nem cria rubrica nesta etapa.
