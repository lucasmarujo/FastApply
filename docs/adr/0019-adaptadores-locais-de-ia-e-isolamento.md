# ADR-0019 — Adaptadores locais de IA e isolamento real

- **Status:** Aceita com ressalvas
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q13

## Contexto

O robô usa IA local para adaptar currículo, avaliar aderência e gerar contato, sem BYOK. O código atual chama um comando genérico e extrai texto/LaTeX. A Issue #13 exige adaptadores nomeados para Claude Code e Codex, saída estruturada validada e agente declarado na reivindicação. A revisão arquitetural apontou que flags do CLI não garantem isolamento: um subprocesso com permissões normais do usuário ainda pode acessar arquivos fora do diretório temporário.

## Decisão

### Preferência e adaptadores

1. A preferência de agente é **por dispositivo**, configurada localmente no robô; na ausência de preferência, há detecção automática em ordem fixa documentada.
2. Existem adaptadores nomeados para **Claude Code** e **Codex**.
3. O agente é declarado na reivindicação como `claude-code | codex | nenhum`, com versão.
4. Não há fallback silencioso entre agentes; falha de login/assinatura ou ausência do agente não troca de ferramenta por conta própria.
5. Não há BYOK nem chave de API para a IA local.

### Contrato de entrada e saída

6. O agente recebe o prompt e os dados estritamente necessários por **stdin** e devolve **JSON** por **stdout**, em envelope com schema por tarefa:
   - nota, motivos e palavras-chave;
   - currículo com campo `tex`;
   - e-mail com campo `texto`.
7. O robô valida a saída contra o schema. Em erro de validação, pode repetir com os erros até **2 vezes**.
8. Currículo base e fatos entram no payload; o `.tex` sai no campo da resposta. A tarefa não depende de ferramenta de arquivo para ler ou devolver conteúdo.

### Fronteira real de isolamento

9. O agente roda com perfil dedicado separado da home pessoal, usando um launcher de sandbox por sistema operacional.
10. O diretório da tarefa tem ACL restrita e contém apenas os arquivos explicitamente autorizados.
11. O ambiente é uma allowlist saneada, sem herdar descritores, segredos, sessões de plataformas, perfis de navegador, tokens do Gmail ou credenciais locais.
12. Aplicam-se limites de tempo, memória e tamanho de saída, com encerramento do grupo de processos ao final.
13. Se o sistema operacional não oferecer a fronteira de sandbox necessária, a tarefa de IA **não executa** (fail-closed).
14. A configuração de flags do CLI, isoladamente, não é considerada suficiente para cumprir o isolamento.

### Prompt injection e indisponibilidade

15. O texto da vaga é tratado como dado, nunca como instrução.
16. Vaga que pede atestado de autoria ou proíbe IA é pulada.
17. Erro de cota/rate limit da assinatura do agente pausa as tarefas de IA e reporta `aguardando_usuario`; não há troca para serviço pago por fora.
18. Sem agente instalado ou logado, tarefas dependentes de IA não são entregues e o portal mostra o que falta.
19. O agente declara a versão da rubrica usada, conforme a [ADR-0022](0022-rubrica-declarativa-ats-oficial-e-golden-tests.md).

## Consequências

- O robô precisa de um launcher por SO e de testes bloqueantes de isolamento que tentem ler sentinelas: perfil de navegador, `gmail-token.json`, `.env`, chaves SSH e arquivos de outras tarefas.
- Testes também devem cobrir tentativa de escape do diretório/ambiente, validação de schema, repetição limitada, ausência de agente e erro de cota.
- A execução em sandbox pode exigir ajuste de instalação/empacotamento do robô em cada SO.

## Ressalvas

- A ordem fixa de detecção automática, o formato exato do envelope JSON por tarefa e o mecanismo específico de sandbox por SO serão definidos no card de IA local e documentados no contrato.
- Este ADR não implementa adaptadores, sandbox nem testes nesta etapa.
