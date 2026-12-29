# ADR-0017 — Governança de branches, CI e CODEOWNERS

- **Status:** Aceita
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q10, Q11, Q11a, Q11b

## Contexto

No estado auditado, as quatro workflows (`Backend`, `Portal`, `Robô` e `Repositório`) usam filtros `paths` no gatilho `pull_request`. Checks obrigatórios de workflows filtrados ficam pendentes quando a pasta não muda, o que trava o merge ou torna a exigência ambígua. O ruleset ativo em `dev` cobre apenas deleção e non-fast-forward; a `main` não tem regra equivalente, não existe `.github/CODEOWNERS` e a `dev` aceita push direto.

## Decisão

### CI em todo PR

1. Remover os filtros `paths` do gatilho `pull_request` das quatro workflows (`backend.yml`, `frontend.yml`, `robo.yml` e `repositorio.yml`).
2. Manter os filtros `paths` no gatilho `push` para a `main`, para não rodar CI desnecessária após merge.
3. Em `pull_request`, as quatro workflows passam a existir em todo PR, e os quatro checks correspondentes são exigidos como obrigatórios.

### Rulesets de `main` e `dev`

4. Aplicar rulesets de proteção em `main` e `dev` exigindo:
   - PR obrigatório;
   - CI verde nos quatro checks;
   - pelo menos 1 aprovação;
   - proibição de autoaprovação (o autor não aprova o próprio PR).
5. Não permitir push direto nem merge sem revisão em `main` ou `dev`.

### CODEOWNERS por caminho

6. O `.github/CODEOWNERS` terá donos por caminho, conforme a configuração aprovada:

| Caminho | Code owners |
| --- | --- |
| Contrato (`backend/api/openapi.yaml`), segurança, protocolo, ADRs (`docs/adr/`) e CI (`.github/`) | `@lucasmarujo`, `@AmrmDev`, `@willradoux` |
| Backend, criptografia, migrações e dados sensíveis | `@lucasmarujo`, `@AmrmDev`, `@willradoux` |
| Frontend | `@lucasmarujo`, `@willradoux` |

7. Caminhos com CODEOWNERS exigem **2 aprovações**, sendo pelo menos 1 de um code owner que não seja o autor. No frontend, os dois donos permitem a revisão quando um deles abre o PR. Mudanças comuns sem code owner exigem 1 aprovação e os checks verdes. CODEOWNERS não impõe a segunda aprovação por caminho; até a fatia de governança definir e ativar um controle obrigatório por caminho, a segunda aprovação é uma conferência manual do mantenedor.
8. Os três handles já têm permissão de escrita confirmada no repositório, requisito para atuação como CODEOWNERS.
9. A configuração acima é registrada nesta ADR; a criação efetiva do `.github/CODEOWNERS`, dos workflows e dos rulesets ocorre na fatia de governança da [ADR-0024](0024-sequencia-de-entrega-e-fatias-verticais.md), após autorização, e não neste pacote documental.

## Consequências

- Todo PR passa a ter os quatro checks, eliminando a ambiguidade de check obrigatório “skipado”.
- O fluxo de contribuição em `PRODUTO.md` não pode mais orientar push direto na `main`.
- Mudanças em contrato, segurança, protocolo, backend/criptografia/migrações e frontend exigem revisão de code owner e duas aprovações.
- A configuração do GitHub (rulesets, branch protection e permissões) precisa ser conferida após a implementação da fatia de governança.

## Ressalvas

- Rulesets e CODEOWNERS são configurações do GitHub e do repositório; este ADR apenas fixa o desenho que deverá ser aplicado.
- A lista de code owners pode ser ajustada apenas por nova decisão explícita; não há pendência de handle nesta ADR.
- Este ADR não altera workflows, rulesets nem cria `.github/CODEOWNERS` nesta etapa.
