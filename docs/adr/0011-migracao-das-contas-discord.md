# ADR-0011 — Migração das contas Discord

- **Status:** Adiada junto com a ADR-0009 — sem troca de login no v1, não há migração
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q3, Q17
- **Relacionada a:** [ADR-0009](0009-conta-propria-e-substituicao-do-ad-001.md), [ADR-0016](0016-lgpd-exclusao-auditoria-e-backup.md)

## Contexto

Existem contas e dados de candidaturas/entrevistas criados sob o login Discord. A [ADR-0009](0009-conta-propria-e-substituicao-do-ad-001.md) propõe substituir esse modelo por conta própria com e-mail e senha. O prazo e o corte desta proposta dependem da aprovação formal do mantenedor. A migração não pode apagar dados de quem ainda não viu o aviso nem manter o Discord como login permanente.

## Decisão

1. As contas e os dados existentes são **preservados**.
2. Após o cutover, a ponte de migração pelo Discord fica disponível por **60 dias**, contados do deploy do corte, com aviso de prazo visível no portal.
3. Durante a ponte, o Discord serve **somente** para:
   - autenticar uma conta existente;
   - comprovar posse daquela conta;
   - permitir o cadastro/verificação de e-mail e a definição de senha da conta própria.
4. Concluída a migração, as sessões antigas são invalidadas e a pessoa passa a entrar com e-mail e senha.
5. Sessões da ponte só permitem concluir a migração. Ao fim dos 60 dias, os endpoints de login pelo Discord são removidos e sessões ou credenciais das contas não migradas deixam de autorizar operações. O plano de rollout deve preservar o canal para pedidos de exportação previsto na ADR-0016 sem reabrir o login legado.
6. Contas que não migrarem ficam **inacessíveis por mais 90 dias**, sem receber novos dados, e depois seguem o procedimento de exclusão da [ADR-0016](0016-lgpd-exclusao-auditoria-e-backup.md).
7. O Discord não volta a ser alternativa permanente de login; a ponte é finita e delimitada.

## Consequências

- A API precisa distinguir contas migradas e não migradas durante a janela, sem expor essa diferença em mensagens que permitam enumeração de contas.
- O portal deve comunicar os prazos e o que acontece com quem não migrar.
- Testes de migração devem cobrir: autenticação pela ponte, cadastro de e-mail/senha, preservação de candidaturas e entrevistas, invalidação de sessões antigas e remoção dos endpoints ao final do prazo.
- O processo de exclusão ao fim dos 90 dias adicionais usa as mesmas garantias de exportação, revogação e auditoria residual da [ADR-0016](0016-lgpd-exclusao-auditoria-e-backup.md).

## Ressalvas

- Os marcos exatos de calendário (data de início e encerramento de cada janela) são operacionais e devem constar no plano de rollout; a duração está decidida (60 + 90 dias).
- Este ADR não altera endpoints nem dados nesta etapa.
