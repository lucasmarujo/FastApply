# ADR-0013 — Ciclo de vida da candidatura e envio desconhecido

- **Status:** Aceita com ressalvas
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q5, com a ressalva da revisão arquitetural sobre autorização e resultado

## Contexto

Hoje `Etapa` cobre apenas o pós-envio (`enviada`, `triagem`, `tecnica`, `final`, `oferta`, `recusada`) e `arquivada` é um booleano ortogonal. Com o robô controlado pela API, a candidatura também precisa representar etapas anteriores ao envio, falhas e resultados que não podem ser comprovados.

Além disso, a permissão de envio emitida pela API não comprova que o clique ocorreu. Se a conexão cair depois da entrega do token, não é seguro presumir que nada foi enviado.

## Decisão

### Extensão aditiva de `Etapa`

1. O enum `Etapa` é estendido aditivamente com as etapas pré-envio:
   - `descoberta`
   - `na_fila`
   - `aguardando_aprovacao`
   - `preparando`
   - `aguardando_usuario`
   - `enviando`
2. Também são adicionados os estados:
   - `falhou`
   - `desconhecida`
3. As etapas existentes (`enviada`, `triagem`, `tecnica`, `final`, `oferta`, `recusada`) são preservadas.
4. `arquivada` continua como booleano ortogonal à etapa durante a v1, conforme a [ADR-0010](0010-nomes-rotas-compatibilidade-e-modelo-v1.md).
5. O mapeamento de etapas e o histórico (`application_stage`) devem ser documentados no contrato antes da implementação.

### Separação entre autorização, tentativa e resultado

6. O fluxo distingue quatro momentos:
   1. preparação da candidatura;
   2. autorização emitida pela API (registro de permissão de envio);
   3. tentativa efetiva de envio pelo robô;
   4. resultado confirmado ou inconclusivo.
7. A autorização emitida não equivale a tentativa de envio nem a envio concluído.
8. Depois que a autorização é emitida, se o resultado não puder ser comprovado, a candidatura faz a transição conservadora para `desconhecida`.
9. A expiração do token de permissão (5 minutos) **não libera reenvio**. A reserva de teto é mantida e o reenvio fica bloqueado.
10. `desconhecida` depende de decisão humana e/ou da tarefa `verificar_envio`; nunca é tratada como falha segura para reenviar automaticamente.
11. Envio e e-mail não possuem retry automático após o ponto de não retorno. Lease vencido de envio após permissão emitida e de e-mail após a tentativa de envio vira `desconhecida`, conforme a [ADR-0012](0012-robo-cliente-do-protocolo-e-api-fonte-de-verdade.md).

## Consequências

- O contrato deve prever transições conservadoras e eventos distintos para autorização emitida, tentativa e resultado.
- Testes devem cobrir: permissão emitida sem resposta do robô, queda após entrega do token, lease vencido após autorização, token expirado e tentativa de reenvio bloqueada.
- O portal precisa diferenciar falha comprovada de resultado desconhecido e nunca oferecer reenvio automático nesse estado.

## Ressalvas

- Os nomes exatos dos eventos/estados internos de autorização e tentativa e o payload de `verificar_envio` serão detalhados no OpenAPI e na implementação, sem alterar a semântica decidida aqui.
- Este ADR não altera schema, código ou endpoints nesta etapa.
