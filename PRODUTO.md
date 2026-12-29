<div align="center">

<img src="frontend/public/assets/logo.svg" width="88" alt="Logo do FastApply" />

# O produto e os times

O que é o FastApply, com o que ele é feito e quem cuida de cada parte.

[A ideia](#a-ideia) · [Como funciona](#como-funciona) · [Stacks](#stacks) · [MCP](#o-mcp-do-fastapply) · [Squads](#squads) · [Fluxo de trabalho](#fluxo-de-trabalho) · [Roteiro](#roteiro)

</div>

> [!NOTE]
> Itens marcados com 🟡 são **propostas**: valem como ponto de partida, mas o time ainda precisa confirmar. O resto já está decidido ou já existe no repositório.
>
> As decisões arquiteturais da Issue #13 estão registradas em [docs/adr/](docs/adr/README.md).


## A ideia

Procurar emprego virou trabalho repetitivo: achar a vaga, ajustar o currículo, preencher o mesmo formulário e anotar tudo numa planilha.

O FastApply faz essa parte. Ele **acha vagas, adapta o currículo para cada uma, envia a candidatura, fala com o recrutador e mostra o andamento num portal**. A pessoa fica com o que só ela pode fazer: conversar, se preparar e escolher.

**Para quem é:** 🟡 pessoas de tecnologia no Brasil que procuram vaga remota, aqui ou fora (e, se listarem cidades em `cidades.json`, presencial ou híbrida nelas).

**Modelo:** o FastApply é **open source**, com [licença MIT](LICENSE), e não tem fins lucrativos. Qualquer pessoa pode usar, estudar e contribuir.

### Princípios

| Princípio | Na prática |
|---|---|
| **A pessoa no controle** | Dá para ver o que foi enviado, pausar o robô e mudar os limites. |
| **Qualidade antes de volume** | Vaga com pouca aderência não vale o envio. |
| **Respeitar limites** | LinkedIn e Gupy têm teto diário de envios, para proteger a conta. Captcha quem resolve é a pessoa. |
| **Dado pessoal é sagrado** | Currículo, respostas e logins nunca entram no git nem em log. O repositório ajuda: veja as [proteções automáticas](README.md#proteções-automáticas). |

## Como funciona

```mermaid
flowchart LR
  A[Buscar vagas] --> B[Dar nota de aderência]
  B --> C[Adaptar o currículo]
  C --> D[Enviar a candidatura]
  D --> E[Falar com o recrutador]
  E --> F[Acompanhar no portal]
  F --> G[Aprender com as respostas]
  G -.-> B
```

| Parte | O que entrega | Hoje |
|---|---|---|
| **Busca** | Vagas do LinkedIn, da Gupy e de sites de carreira (Ashby, Greenhouse, Lever e outros) | Funciona na linha de comando |
| **Currículo camaleão** | Um PDF por vaga, gerado do currículo em LaTeX e conferido contra os fatos | Funciona na linha de comando |
| **Candidatura** | Formulário preenchido e enviado, sem envio repetido | Funciona na linha de comando, em parte das plataformas |
| **Contato com o recrutador** | E-mail sobre a vaga, com o currículo camaleão em PDF, pela conta da própria pessoa | Autorização e registro na API prontos; integração com o robô depende da #13 e da #34 |
| **Portal** | Candidaturas, fila do robô, agenda, análises, nota de ATS, configurações, tokens MCP e LGPD | Protótipo com dados de exemplo |
| **Mentor** | Gaps do currículo e o que estudar primeiro | Simulado com respostas prontas; integração externa decidida para o v1 |
| **API** | Contas, dados, fila, autorizações e ligação entre portal e robô | Login pelo Discord, candidaturas, entrevistas, agenda no Google e autorização de contato prontos. Conta própria proposta para o v1; portal ainda mostra dados de exemplo |
| **MCP** | FastApply dentro de assistentes de IA | Não começou; desenho do v1 decidido |

> **ATS** é o sistema que as empresas usam para receber e filtrar currículos.

### Contato com o recrutador

Só preencher o formulário deixa a pessoa no meio de centenas de currículos. Por isso, a automação também **manda um e-mail para o recrutador da vaga**.

Todo contato leva:

- **Muito interesse na vaga:** cita o cargo e a empresa e diz por que a pessoa quer aquela vaga.
- **Por que ela combina:** um ou dois pontos do currículo que respondem ao que a vaga pede.
- **Tom educado e formal:** saudação, texto curto, agradecimento e despedida. Sem gíria, sem emoji e sem cobrança.
- **O currículo camaleão em PDF:** em anexo, o mesmo que foi feito para aquela vaga.

O contato exige candidatura confirmada, autorização da API e aceite próprio para e-mail, separado dos aceites de modo automático e automação por plataforma. Os aceites são revogáveis. Revisar antes de enviar é o padrão; no modo automático, atendidas essas condições, não é preciso aprovar cada e-mail. Em qualquer modo o robô confere o texto e bloqueia o envio se uma regra falhar. O Gmail local usa apenas o escopo `gmail.send`, com o token no cofre local.

Regras do v1:

| Regra | Por quê |
|---|---|
| Um contato por candidatura, sem repetir | Insistir parece spam e queima a pessoa; garantido por restrição única no banco |
| Texto próprio para cada vaga | Mensagem copiada não mostra interesse |
| Só o que está no currículo da pessoa | O recrutador vai perguntar na entrevista |
| Teto diário configurável de e-mails (padrão 10/dia) | Evita que o endereço da pessoa caia em spam |
| Tudo registrado no portal, com metadados | A pessoa sabe o que foi dito em nome dela |
| Sem recrutador identificado, sem contato | Melhor não enviar do que enviar para a pessoa errada |
| Endereço publicado na vaga ou no site oficial, com domínio coerente | Nunca adivinhar e-mail nem usar endereço sem relação com a empresa |
| Conferência determinística antes do envio | Falha de regra não envia e registra o motivo |

#### Depois: mensagem no LinkedIn

A primeira versão fala com o recrutador **só por e-mail**. A mensagem no LinkedIn fica para a fase seguinte.

> [!WARNING]
> Mensagem automática no LinkedIn pode levar a **limite, suspensão ou bloqueio da conta da pessoa**. Antes de começar essa fase, o time precisa avaliar o risco, e a pessoa precisa ser avisada e ligar a opção por conta própria.

## Stacks

| Parte | Pasta | Stack | Situação |
|---|---|---|---|
| **API** | `backend/` | **Go** | Decidido |
| **MCP** | `backend/` | **Go** | Decidido |
| **Portal** | `frontend/` | React, TypeScript, Vite, Tailwind, Motion e Zustand | Em uso |
| **Robô** | `apply_automation/` | Node.js 22+, agent-browser e Chromium | Em uso |
| **Currículo** | `apply_automation/curriculo/` | LaTeX, Tectonic e um agente de IA | Em uso |
| **Banco de dados** | `backend/` | PostgreSQL | Decidido |
| **Contrato da API** | `backend/` | REST descrito em OpenAPI 3.1 | Decidido |
| **SDK do MCP** | `backend/` | SDK oficial de MCP para Go | Decidido |
| **Mentor** | `backend/` | Groq principal, OpenRouter como fallback | Decidido |

**Node.js no robô:** o requisito efetivo é o [`engines` do pacote](apply_automation/package.json). A integração do PR #92 eleva o mínimo para 22.9.0 pelo carregamento nativo do `.env`; este pacote documental não altera os executáveis.

**Por que Go:** a API e o MCP usam a mesma stack e o mesmo contrato OpenAPI, viram executáveis simples de publicar e lidam bem com muitas tarefas ao mesmo tempo.

### Como as partes se ligam

```mermaid
flowchart TB
  P[Portal<br/>React] --> API
  IA[Assistente de IA] --> MCP[MCP do FastApply<br/>Go]
  MCP --> API[API<br/>Go]
  API --> DB[(PostgreSQL)]
  API --> MENTOR[Mentor<br/>Groq / OpenRouter]
  API <--> R[Robô<br/>Node.js]
  R --> V[LinkedIn, Gupy e sites de carreira]
  R --> G[Gmail local<br/>gmail.send]
  G --> M[Recrutador<br/>por e-mail]
```

**O robô roda na máquina da pessoa.** A API é a fonte de verdade de fila, estados, configurações e tetos; o robô é cliente do protocolo e só guarda localmente segredos, perfis de navegador, PDFs e cache temporário.

Este é o desenho alvo. Hoje o portal e o robô ainda não conversam.

A regra que segura o desenho: **tudo passa pela API**. Portal e MCP não acessam o banco direto. Assim, permissão e limite ficam num lugar só. As decisões completas de protocolo, fila, IA local e rubrica estão nas [ADRs](docs/adr/README.md).

### Login e segurança

🟡 **A ADR-0009 propõe uma conta própria do FastApply**, usando e-mail e senha, sujeita à aprovação formal do mantenedor. A senha seria guardada apenas como hash **Argon2id**, o e-mail seria verificado por link e a recuperação de senha usaria o mesmo canal transacional. A proposta prevê sessão de **30 dias com renovação**, cookie `HttpOnly`, `Secure`, `SameSite=Lax` e proteção CSRF. A substituição do login pelo Discord e as janelas de migração de 60 e 90 dias da ADR-0011 ainda dependem da mesma aprovação. Até lá, o login vigente continua sendo pelo Discord.

A pessoa pode **exportar seus dados** e **apagar a conta**. Na exclusão, dados pessoais e credenciais são apagados, sessões, robôs e tokens MCP são revogados e tarefas pendentes são canceladas; a auditoria residual segue uma lista fechada de eventos anonimizados por 90 dias.

No desenho v1, sessões das plataformas e cache sensível são criptografados em repouso e ficam **somente na máquina da pessoa**; credenciais do Gmail ficam no cofre local. No servidor, os campos sensíveis exigidos pela Issue #13 usam **AES-256-GCM**, com chave fora do banco em chaveiro versionado por variável de ambiente e rotação que mantém a chave anterior para leitura.

Regras decididas:

| Regra | Na prática |
|---|---|
| Senha das plataformas nunca é guardada | A pessoa entra no site uma vez e o robô usa só a sessão |
| A sessão da plataforma fica na máquina da pessoa | As sessões do LinkedIn, Gupy e Gmail não passam pelo nosso servidor |
| Criptografia forte, com a chave separada | AES-256-GCM nos campos sensíveis do servidor, com chaveiro versionado em ambiente |
| Sessão vence e pode ser apagada | A pessoa desconecta quando quiser, e o robô pede um novo login |
| Nada de sessão em log, git ou mensagem de erro | Vale para cookie, token, chave e dado pessoal |

> Um JWT comum é **assinado, não criptografado**: quem pega o token consegue ler o que tem dentro. Por isso ele também precisa ser protegido ao ser guardado.

### Mentor

O Mentor do portal é a única IA externa do v1. Ele usa **Groq como provedor principal** e **OpenRouter como fallback**, apenas em timeout, HTTP 429 ou HTTP 5xx; erros de autenticação ou configuração não fazem fallback. O circuit breaker é independente por provedor, com padrões iniciais de 20 perguntas/conta/dia, 1.024 tokens de saída, timeout de 20 s e 5 falhas consecutivas com circuito aberto por 60 s, todos sujeitos a hard caps absolutos no servidor.

O prompt enviado ao provedor leva apenas a pergunta e um resumo minimizado (nota ATS, gaps, critérios e estatísticas do funil), sem currículo completo, respostas, contatos ou dados de sessão. Quando os dois provedores falham, o Mentor usa o fallback determinístico de ATS + gaps calculado pelo backend. O portal avisa que o Mentor usa serviço externo.

## O MCP do FastApply

MCP é um padrão que deixa um assistente de IA usar ferramentas de fora. Com o nosso, a pessoa conversa com o assistente dela e o FastApply executa.

> "Quais vagas novas combinam comigo?"
>
> "Prepara meu currículo para a segunda."
>
> "Como estão minhas entrevistas desta semana?"

O MCP roda como binário Go separado (`backend/cmd/mcp`), por **stdio local** na máquina da pessoa, e fala com a API por HTTPS; nunca acessa o banco. A autenticação é por token pessoal `fa_mcp_...`, de 256 bits, exibido uma única vez, armazenado só como hash SHA-256, com escopos de leitura e de criar tarefa, validade padrão de 90 dias renovável, revogação e auditoria. OAuth fica para depois do v1.

Ferramentas do v1:

| Ferramenta | Faz | Muda algo? |
|---|---|---|
| `buscar_vagas` | Lista vagas com nota de aderência | Não |
| `listar_candidaturas` | Mostra candidaturas e etapas | Não |
| `analisar_curriculo` | Dá a nota de ATS e aponta os gaps | Não |
| `adaptar_curriculo` | Solicita a geração do currículo para uma vaga | Sim, cria tarefa |
| `enviar_candidatura` | Solicita o envio da candidatura | **Sim, pede confirmação explícita** |

Regras do MCP: cada pessoa só enxerga os próprios dados. `enviar_candidatura` exige confirmação explícita para a vaga e aplica as mesmas regras de elegibilidade, aprovação, aceites, pausas, tetos e permissão de envio do portal.

## Squads

São **3 squads com 4 pessoas cada**, 12 no total. Cada squad tem uma label no GitHub.

| Squad | Label | Missão | Stack principal |
|---|---|---|---|
| **IA** | `IA` | Escolher bem as vagas, adaptar o currículo e orientar a pessoa | Node.js, LaTeX e agentes de IA |
| **Backend** | `Backend` | Guardar os dados com segurança e ligar todas as partes | Go |
| **Frontend** | `Frontend` | Deixar tudo claro e fácil de usar | React e TypeScript |

Para tarefas gerais do projeto, como infraestrutura, CI e decisões compartilhadas, use a label `Devops`. Qualquer um dos três squads pode assumir essas tarefas.

### Quem cuida do quê

🟡 Divisão proposta:

| Squad | Cuida de |
|---|---|
| **IA** | Busca e nota das vagas, currículo camaleão, robô de candidatura, contato com o recrutador, Mentor e a definição das ferramentas do MCP (o que cada uma faz e como é descrita para o assistente) |
| **Backend** | API, contas e permissões, banco de dados, fila de tarefas e a construção do servidor MCP |
| **Frontend** | Portal, componentes, acessibilidade, estados de erro e de espera, e a troca dos dados de exemplo pela API |

### Pessoas

Preencham com o usuário do GitHub.

| Squad | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| **IA** | [@lucasmarujo](https://github.com/lucasmarujo) | [@AmrmDev](https://github.com/AmrmDev) | [@hemkdev](https://github.com/hemkdev) | _a definir_ |
| **Backend** | [@MauricioAraujo1](https://github.com/MauricioAraujo1) | [@LucasTrombiniBatista](https://github.com/LucasTrombiniBatista) (também ajuda no DevOps) | [@otaviosrb](https://github.com/otaviosrb) | _a definir_ |
| **Frontend** | [@willradoux](https://github.com/willradoux) | _a definir_ | _a definir_ | _a definir_ |

### Quando a tarefa cruza squads

1. Abra **uma issue por squad**, cada uma com a sua label, e ligue uma à outra.
2. Combinem o contrato primeiro: o que entra, o que sai e o que acontece no erro.
3. Com o contrato fechado, cada squad segue sem esperar a outra.

## Fluxo de trabalho

Toda tarefa é uma **issue** do repositório. O [**quadro do FastApply**](https://github.com/users/lucasmarujo/projects/3) mostra essas issues em um kanban, com os campos squad, prioridade e tamanho.

Colunas:

```mermaid
flowchart LR
  A[Backlog] --> B[Pronta]
  B --> C[Em andamento]
  C --> D[Em revisão]
  D --> E[Concluída]
```

| Coluna | A issue está aqui quando |
|---|---|
| **Backlog** | É uma ideia ou um problema ainda sem detalhe |
| **Pronta** | Dá para começar sem perguntar nada |
| **Em andamento** | Alguém assumiu e está fazendo |
| **Em revisão** | O trabalho está pronto e outra pessoa está conferindo |
| **Concluída** | Está na `main` e funcionando |

### Da ideia à entrega

1. **Abra a issue** com o prefixo `[IA]` para o robô, `[Frontend]` para o portal, `[Backend]` para a API ou `[Devops]` para assuntos gerais. Use o mesmo nome sem colchetes na label e no campo Squad do formulário e do Project.
2. **Detalhe** até ela poder ir para Pronta.
3. **Assuma:** coloque seu nome e mova para Em andamento. 🟡 Uma tarefa por pessoa de cada vez.
4. **Faça e teste.** Rode os testes da pasta em que mexeu.
5. **Entregue.** Abra um PR e respeite as verificações e revisões vigentes. A [ADR-0017](docs/adr/0017-governanca-de-branches-ci-e-codeowners.md) descreve a política-alvo de proteção de `dev` e `main`; este pacote não altera workflows ou rulesets. Referencie a issue no PR para `dev`. Reserve `Closes #12` para a entrega completa à branch padrão: em PR para `dev`, o GitHub não fecha a issue automaticamente.

### Modelo do card

O [padrão oficial dos cards](docs/cards.md) é obrigatório para pessoas, agentes e automações. Ao [abrir uma issue](https://github.com/lucasmarujo/FastApply/issues/new/choose), escolha **Tarefa**. O formulário já vem com estes campos:

| Campo | O que responde |
|---|---|
| **Título** | `[Squad] Verbo + resultado` |
| **Squad, tipo, prioridade e tamanho** | Quem faz, o que é, qual a urgência e quanto trabalho dá |
| **Contexto** | Qual é o problema e por que resolver agora |
| **Objetivo** | Quem quer, o que quer e para quê |
| **Escopo** | O que entra e o que **não** entra |
| **Critérios de aceite** | O que precisa ser verdade para aceitar a entrega |
| **Notas técnicas e dependências** | Contratos, arquivos e o que trava ou destrava |
| **Definição de pronto** | O que vale para toda tarefa: testes, documentação e segurança |

**Critério de aceite bom dá para testar com sim ou não.** Use "dado, quando, então":

| Evite | Prefira |
|---|---|
| A busca tem que ser rápida | Dado 1.000 candidaturas, quando a pessoa busca, então a lista aparece em até 1 segundo |
| Tratar erros | Dado que a API caiu, quando a tela abre, então aparece um aviso e o botão "Tentar de novo" |

O card só vai para **Pronta** com os critérios de aceite escritos. Só vai para **Concluída** com todos marcados.

<details>
<summary><strong>Ver um card preenchido</strong></summary>

<br />

**[IA] Enviar e-mail ao recrutador com o currículo camaleão**

`IA` · Funcionalidade · P2 · M

**Contexto**

Hoje a automação só preenche o formulário. A pessoa fica no meio de muitos currículos e o recrutador não sabe do interesse dela.

**Objetivo**

**Como** pessoa candidata, **quero** que o recrutador receba um e-mail sobre a vaga, **para** aumentar a chance de uma conversa.

**Escopo**

- **Entra:** escrever o texto em tom educado e formal, conferir, anexar o PDF, enviar conforme o modo da conta (revisão ou automático) e registrar o envio.
- **Não entra:** mensagem pelo LinkedIn e resposta automática ao recrutador.

**Critérios de aceite**

- [ ] **Caminho feliz:** dado que a candidatura foi enviada e o e-mail do recrutador é conhecido, quando o robô faz o contato, então o e-mail cita o cargo e a empresa e leva o currículo camaleão daquela vaga em PDF.
- [ ] **Tom:** dado que o texto foi escrito, quando o robô confere, então ele tem saudação, agradecimento e despedida, sem gíria nem emoji. Se não passar, não é enviado.
- [ ] **Sem repetir:** dado que o recrutador já recebeu um e-mail sobre a vaga, quando o robô roda de novo, então nada é enviado.
- [ ] **Sem contato:** dado que não há e-mail do recrutador, quando o robô chega nessa etapa, então ele pula o contato e registra o motivo.
- [ ] **Erro:** dado que o PDF não foi gerado, quando o robô tenta enviar, então o e-mail não sai e a falha fica registrada.

**Dependências**

As regras do v1 estão neste documento e nas [ADRs](docs/adr/README.md): endereço publicado na vaga ou no site oficial com domínio coerente, Gmail local na conta da pessoa e envio somente após a permissão do protocolo.

</details>

## Roteiro

Ordem decidida para o v1, sem datas. As dependências podem ser paralelizadas quando o contrato estiver fechado, mas nenhum cliente, robô ou MCP começa antes do contrato que consome.

| Etapa | Entrega | Depende de |
|---|---|---|
| **1. Decisões** | ADRs da Issue #13, atualização de `PRODUTO.md` e `.specs/STATE.md` | — |
| **2. Fundação** | Conta própria, sessão, criptografia, migrações e LGPD | 1 |
| **3. Contrato central** | OpenAPI do protocolo, modelo de tarefas, estados, autorização e idempotência | 1 e 2 |
| **4. Integração vertical** | Robô + API + portal com fluxo real de uma candidatura; contato com recrutador converge para o protocolo único | 2 e 3 |
| **5. IA local e rubrica** | Adaptadores, isolamento, avaliação e golden tests; ATS oficial no backend | 3 (integra-se a 4) |
| **6. Mentor** | Integração externa, cotas, circuit breaker, fallback e fallback determinístico ATS + gaps | 2, 3 e 5 |
| **7. MCP** | Cliente local via stdio e ferramentas autorizadas | 3 e 4 |
| **8. Governança e validação final** | CI em todo PR, CODEOWNERS, rulesets e testes ponta a ponta | 2 a 7 |

As fatias verticais, os escopos e as dependências dos próximos cards estão na [ADR-0024](docs/adr/0024-sequencia-de-entrega-e-fatias-verticais.md).

### Como saber se está dando certo

🟡 Número principal: **quantas candidaturas viram conversa**. Enviar muito sem resposta não conta como sucesso.

Também vale olhar a taxa de resposta por plataforma, o tempo até a primeira resposta e os envios que falharam.

## Já decidido

| Assunto | Decisão |
|---|---|
| **API e MCP** | Go; MCP usa SDK oficial e binário separado |
| **Formato da API** | REST descrito em OpenAPI 3.1 |
| **Banco de dados** | PostgreSQL; fila no próprio banco com `FOR UPDATE SKIP LOCKED` |
| **Login no FastApply** | 🟡 Proposta de conta própria com e-mail + senha (Argon2id), sujeita à aprovação; hoje o login é pelo Discord |
| **Onde o robô roda** | Na máquina da pessoa, como cliente do protocolo; API é a fonte de verdade |
| **Login das plataformas** | Cookie ou token JWT somente na máquina da pessoa |
| **Contato com o recrutador** | E-mail pela conta da pessoa via Gmail local (`gmail.send`), só com endereço publicado e domínio coerente; um por candidatura, com revisão ou modo automático conforme configuração |
| **Mentor** | Groq principal, OpenRouter como fallback; fallback determinístico de ATS + gaps |
| **MCP** | Stdio local, token pessoal `fa_mcp_...` com escopos de leitura e criar tarefa, validade padrão de 90 dias |
| **LGPD** | Exportação e exclusão; auditoria residual anonimizada por 90 dias; backup de 7 dias com livro de exclusões |
| **Governança** | PR obrigatório em `main` e `dev`, quatro checks de CI, 1 aprovação (2 em caminhos com CODEOWNERS) e CODEOWNERS por caminho |
| **Modelo do produto** | Open source, sem fins lucrativos |
| **Licença** | MIT |

## Em aberto

Nada aqui está decidido. A recomendação é só um ponto de partida para a conversa.

| Assunto | 🟡 Recomendação | Quem decide |
|---|---|---|
| **Quem completa os squads** | 🟡 Começar pelo Backend, que destrava o portal e o robô. Faltam 1 pessoa em IA, 1 em Backend e 3 em Frontend | Os três squads |
| **Operação de e-mail transacional por ambiente** | 🟡 Remetente, domínio e credenciais SMTP definidos no deploy; em desenvolvimento e testes vale o sender de captura local, sem segredo real | Quem opera cada ambiente |
