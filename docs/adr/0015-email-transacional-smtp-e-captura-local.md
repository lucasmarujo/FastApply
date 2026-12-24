# ADR-0015 — E-mail transacional via SMTP e captura local

- **Status:** Aceita
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q8

## Contexto

Verificação de e-mail e recuperação de senha dependem de envio transacional. O FastApply é open source e self-hosted; um provedor HTTP específico acoplaria o projeto a uma API comercial. Em desenvolvimento e testes, o envio real não deve ocorrer.

## Decisão

1. O envio transacional fica atrás de uma interface `email.Sender`.
2. O driver obrigatório do v1 é **SMTP configurável por variável de ambiente**: host, porta, usuário, senha, remetente e TLS.
3. Em desenvolvimento e testes, um sender de captura grava a mensagem (incluindo links de verificação/recuperação) em arquivo local ignorado pelo git.
4. O sender de captura nunca escreve link, token ou corpo da mensagem em log.
5. Drivers de provedores HTTP e outros provedores podem ser adicionados depois como novo driver, sem alterar o domínio.
6. Não há escolha de provedor comercial nem integração com API HTTP específica obrigatória no v1.

## Consequências

- A configuração de SMTP precisa ser validada na subida quando o driver SMTP estiver ativo.
- Testes de verificação de e-mail e recuperação de senha usam o sender de captura e conferem o conteúdo sem depender de rede.
- Logs de falha de envio não podem expor destinatário, link, token nem corpo.

## Ressalvas

- A operação de cada ambiente (remetente, domínio e credenciais SMTP reais) continua sendo configuração de deploy e não é decidida por este ADR.
- O nome exato das variáveis de ambiente e o formato do arquivo de captura serão definidos no card de implementação/`.env.example`.
- Este ADR não implementa o driver nesta etapa.
