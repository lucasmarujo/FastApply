# ADR-0009 — Conta própria com e-mail e senha e substituição do AD-001

- **Status:** Adiada — em 2026-12-29 o mantenedor decidiu manter o login pelo Discord no v1
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q1, Q3, Q17
- **Substituiria:** `AD-001` (login exclusivamente pelo Discord), após aprovação

> O `AD-001` continua valendo: só entra quem é membro do servidor da Acelera Dev. O texto abaixo fica como ponto de partida se a troca voltar à pauta. O robô e os dados pertencem à conta, e não ao Discord, então trocar o login depois não os afeta.

## Contexto

O `AD-001`, registrado em [`.specs/STATE.md`](../../.specs/STATE.md), determina que a conta do FastApply entra somente pelo Discord e apenas para membros do servidor da Acelera Dev. A Issue #13 define a conta própria do FastApply como identidade do produto e determina que o v1 não dependa de login por terceiros.

A troca precisa preservar as contas e os dados existentes durante uma janela de migração, sem manter dois modelos de identidade permanentes. A ponte para contas antigas está detalhada na [ADR-0011](0011-migracao-das-contas-discord.md).

## Decisão

1. O login do FastApply passa a ser uma **conta própria do FastApply**, autenticada por **e-mail e senha**.
2. A senha é armazenada somente como hash **Argon2id**, com os parâmetros de custo definidos e testados na implementação.
3. O e-mail é verificado por link enviado pelo driver de e-mail definido na [ADR-0015](0015-email-transacional-smtp-e-captura-local.md). A recuperação de senha usa o mesmo canal.
4. A sessão dura **30 dias com renovação**, usa cookie `HttpOnly`, `Secure` e `SameSite=Lax` e exige proteção CSRF nos métodos que mudam estado.
5. Aplicam-se limite de tentativas de login, mensagens idênticas para conta existente e inexistente, isolamento total entre contas e respostas de recurso alheio indistinguíveis de recurso inexistente.
6. Após aprovação formal e implementação do corte, o `AD-001` ficará **revogado e substituído** por esta ADR. Até lá, permanece vigente no `.specs/STATE.md`.
7. O Discord não é modelo de login do v1. Ele permanece apenas como mecanismo temporário e delimitado da ponte de migração descrita na [ADR-0011](0011-migracao-das-contas-discord.md), até a remoção dos endpoints correspondentes.
8. Exportação de dados e exclusão de conta fazem parte da conta própria, conforme a [ADR-0016](0016-lgpd-exclusao-auditoria-e-backup.md).

## Consequências

- O portal e a API precisam oferecer cadastro, verificação de e-mail, login, recuperação de senha, encerramento de sessão e gestão de sessões da própria conta.
- As rotas e os payloads exatos de conta e autenticação entram no contrato OpenAPI antes dos cards de cliente e servidor, conforme a [ADR-0025](0025-contratos-http-e-tipos-openapi.md).
- Endpoints atuais de login pelo Discord não podem ser tratados como login definitivo. Sua manutenção ou remoção segue os prazos da [ADR-0011](0011-migracao-das-contas-discord.md).
- Testes de autenticação devem cobrir Argon2id, expiração e renovação de sessão, CSRF, rate limit, mensagens indistinguíveis e isolamento entre contas.

## Ressalvas

- A configuração operacional de envio de e-mail em cada ambiente (remetente, domínio e credenciais SMTP) ainda depende do deploy; o desenho técnico do canal está fechado na [ADR-0015](0015-email-transacional-smtp-e-captura-local.md).
- Este ADR não altera código, schema nem endpoints nesta etapa.
