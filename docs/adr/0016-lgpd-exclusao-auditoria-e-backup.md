# ADR-0016 — LGPD: exclusão, auditoria residual e backup

- **Status:** Aceita com ressalvas
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q9, Q9b, Q15
- **Ressalva vinculante:** auditoria não é justificativa genérica para conservar dados pessoais

## Contexto

A Issue #13 exige exportação e exclusão de conta no v1, além de retenção de eventos de tarefa por 90 dias e logs por 30 dias. A revisão arquitetural apontou a necessidade de separar auditoria residual anonimizada do livro operacional de exclusões usado em restauração de backup.

## Decisão

### Exportação e exclusão

1. A pessoa pode exportar seus dados em JSON antes da exclusão, com currículo base, fatos, respostas, preferências, vagas, candidaturas/histórico, entrevistas, tarefas/eventos e metadados de contato, sem hashes de senha, tokens ou segredos.
2. A exclusão apaga imediatamente os dados pessoais e credenciais da conta.
3. Na exclusão, são revogadas sessões, credenciais de robô e tokens MCP; tarefas pendentes são canceladas.
4. A operação não mantém uma carência de 30 dias para os dados pessoais no banco primário.
5. Eventos e registros de auditoria só podem sobreviver na forma estritamente definida na allowlist anonimizada abaixo.

### Auditoria residual — allowlist fechada (Q9b)

6. Sobrevivem somente eventos de segurança estritamente necessários, limitados à seguinte allowlist: conclusão de pedido de exclusão; pareamento/revogação de robô; emissão/revogação de token MCP; bloqueios por tentativas.
7. A allowlist é fechada: o que não estiver nela é apagado junto com a conta.
8. O registro residual contém apenas **tipo do evento, resultado e dia (ou faixa de dia)**, sem:
   - `account_id`;
   - IDs de dispositivo ou token;
   - e-mail, nome ou outro identificador direto ou indireto;
   - IP, user agent ou `request_id`;
   - payload.
9. O prazo de retenção da auditoria residual é de **90 dias**, alinhado aos eventos de tarefa.
10. O registro deve deixar explícitos a finalidade e o prazo no aviso de privacidade e neste ADR. A auditoria nunca serve para conservar dados pessoais por conveniência genérica de investigação.
11. Demais eventos, contatos e dados da conta são removidos no procedimento de exclusão.

### Logs operacionais

12. Logs operacionais duram **30 dias**, são JSON com `request_id` e não carregam pergunta, currículo, resposta, token ou dado pessoal.

### Backup e restauração (Q15)

13. Backup diário do banco em produção com retenção de **7 dias**.
14. A exclusão é imediata no banco primário.
15. Existe um **livro mínimo de exclusões** com UUID da conta e instante da exclusão, sem nome/e-mail, mantido somente pela janela de 7 dias dos backups.
16. O livro é mecanismo operacional separado da auditoria residual; o UUID nele **não é dado anônimo**, é identificador pseudônimo de acesso restrito ao processo de restauração.
17. O livro deve sobreviver à restauração de um snapshot anterior do banco. Um restore usa o livro vigente e aplica a limpeza antes de devolver o ambiente ao ar; se o livro estiver indisponível ou a limpeza falhar, o ambiente não é reaberto.
18. O registro do livro é apagado após a expiração efetiva de todos os backups que poderiam restaurar aquela conta.

## Consequências

- O schema precisa prever `audit_log` e mecanismo de exclusão/ledger compatível com as garantias acima.
- O runbook de backup/restore deve ser testado como critério de aceite, incluindo a limpeza pré-serviço.
- Testes devem verificar que nenhum identificador proibido aparece na auditoria residual e que a exclusão remove dados pessoais, credenciais e tarefas pendentes.

## Ressalvas

- A implementação deve ser compatível com a LGPD e obrigações de conservação aplicáveis; qualquer retenção diferente exige nova decisão e ADR.
- A forma exata de armazenamento do livro de exclusões e o script de restore serão definidos no card de fundação/LGPD.
- Este ADR não cria tabelas, scripts nem políticas operacionais nesta etapa.
