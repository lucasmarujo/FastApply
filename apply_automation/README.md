# AutoApply (core)

Núcleo da candidatura automática do FastApply. Só o motor: sem LP, sem plataforma, sem tracker e sem nenhum dado do usuário (respostas, currículo, sessões e tokens ficam em `dados/`, fora do git).

## O que tem

| Pasta                       | Faz                                                                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vagas/vagas.mjs`           | Busca vagas remotas nos ATS (Ashby, Greenhouse, Lever, Workable, SmartRecruiters, Recruitee, Teamtailor), filtra, deduplica e grava o dia em `VAGAS_DIR` |
| `vagas/fontes/linkedin.mjs` | LinkedIn: busca pública e envio pela Candidatura simplificada (navegador logado)                                                                         |
| `vagas/fontes/gupy.mjs`     | Gupy: busca pela API pública e envio pelo navegador logado                                                                                               |
| `vagas/fontes/comum.mjs`    | Normalização de empresa, bloqueio e leitura de descrições                                                                                                |
| `vagas/candidatar.mjs`      | Lê o formulário da vaga, sugere respostas de `respostas.json`, valida e envia; trava contra envio duplicado; captcha assistido                           |
| `vagas/adiar.mjs`           | Lista de vagas adiadas (captcha, pergunta aberta) com as respostas prontas                                                                               |
| `conta/robo.mjs`            | Liga o robô à conta do FastApply com um código e pede à API a autorização para escrever a um recrutador                                                  |
| `contato/`                  | `gmail.mjs` conecta o seu Gmail; `recrutador.mjs` confere o texto e envia o e-mail que a API autorizar                                                   |
| `curriculo/camaleao.mjs`    | Currículo camaleão: reescreve o `.tex` base para a vaga com um agente, valida que nada foi inventado (contra `fatos.txt`) e compila o PDF com o Tectonic |
| `navegador/`                | `nav`: agent-browser com perfil persistente do Chrome por serviço; `tela-*`: tela remota (noVNC) para login e captcha                                    |
| `AGENTS.md`                 | Como trabalhar no robô: peças, comandos, rotina de busca e de candidatura e as regras do produto                                                         |
| `docs/`                     | Notas do currículo camaleão e do navegador                                                                                                               |

## Rodar

Requisitos: Node 22.9+, [agent-browser](https://github.com/vercel-labs/agent-browser) + Chromium, [Tectonic](https://tectonic-typesetting.github.io/) e um agente de código no PATH (`claude` por padrão).

```sh
npm install             # ferramentas de desenvolvimento
cp .env.example .env    # ajuste os caminhos
npm test                # alguns testes do camaleão precisam de dados/curriculos
node --env-file-if-exists=.env vagas/vagas.mjs buscar --dias 3 --limite 20
node --env-file-if-exists=.env vagas/candidatar.mjs envios
```

Execute os comandos em `apply_automation/`. O `.env` é opcional; caminhos relativos de dados, PDFs e cache partem dessa pasta. Para o executável do Tectonic e o agente de currículo, use um nome no `PATH` ou um caminho absoluto. Variáveis já definidas no ambiente têm precedência. Os atalhos `npm run buscar`, `npm run candidatar` e `npm run camaleao` também carregam o arquivo; por exemplo, `npm run candidatar -- envios`.

Dados do usuário em `dados/` (ignorado pelo git): `curriculos/base/*.tex`, `curriculos/fatos.txt`, `vagas/respostas.json`, `vagas/bloqueadas.json`, `vagas/cargos.json` e os perfis do navegador em `perfis/`.

## Conectar à sua conta

Com um código de conexão da sua conta do FastApply (ele vale por 10 minutos), rode:

```sh
node --env-file-if-exists=.env conta/robo.mjs conectar CODIGO "Notebook de casa"
node --env-file-if-exists=.env conta/robo.mjs ligar
```

`ligar` avisa a cada 30 segundos que o robô está no ar, até você apertar `Ctrl+C`. `status` confere a conexão uma vez. A credencial fica só neste computador, em `dados/robo-credencial.json`: trate como uma senha. Para usar outra cópia da API, mude `FASTAPPLY_URL` no `.env` e conecte de novo.

A tela do portal que gera o código ainda não existe. Para desenvolver, suba a API na sua máquina, entre, e gere o código em http://localhost:8080/docs, na rota `POST /v1/robot-devices/pairing-codes`.

## Conectar o Gmail

O e-mail ao recrutador sai da sua conta, com permissão só de enviar (`gmail.send`): o robô não lê, não lista e não apaga e-mail. Uma vez só, crie o cliente do Google na sua conta:

1. No [Google Cloud Console](https://console.cloud.google.com), crie um projeto e ative a **Gmail API**.
2. Em **Google Auth Platform**, preencha o nome do app e o seu e-mail, escolha o público **Externo**, coloque-se em **Usuários de teste** e, em **Acesso a dados**, declare só o escopo `gmail.send`.
3. Em **Clientes**, crie um cliente do tipo **App para computador** e copie o ID e a chave para `GMAIL_CLIENT_ID` e `GMAIL_CLIENT_SECRET` no `.env`.

```sh
node --env-file-if-exists=.env contato/gmail.mjs conectar
node --env-file-if-exists=.env contato/gmail.mjs status
node --env-file-if-exists=.env contato/gmail.mjs desconectar
```

Com o app em **Teste**, o Google vence o acesso em 7 dias: é só rodar `conectar` de novo. O token fica só neste computador, em `dados/gmail-token.json`. `desconectar` apaga o arquivo e pede ao Google a revogação; se ela não for confirmada, remova o acesso em [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

Cada e-mail só sai com a autorização da API (robô conectado, contato por e-mail ligado e aceito na sua conta) e uma vez por tentativa. Se não der para saber se ele saiu, o resultado fica `desconhecido` e nada é reenviado.

## Sua configuração

Nada de uma pessoa fica no código: as regras são suas e moram em `VAGAS_DIR` (`./dados/vagas` no `.env.example`) e no `.env`.

| O quê                                 | Onde                                                    | Sem configurar                                                  |
| ------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------- |
| Empresas bloqueadas                   | `bloqueadas.json` (modelo em `bloqueadas.exemplo.json`) | Nenhuma empresa bloqueada                                       |
| Cargos e termos de busca              | `cargos.json` (modelo em `cargos.exemplo.json`)         | Padrão de desenvolvimento de software (backend, full stack, IA) |
| Cidades para presencial ou híbrido    | `cidades.json` (modelo em `cidades.exemplo.json`)       | Só vaga remota                                                  |
| Nome do PDF anexado                   | `CURRICULO_PDF_NOME`                                    | `Resume.pdf`                                                    |
| Agente do camaleão                    | `CAMALEAO_AGENTE` e `CAMALEAO_AGENTE_ARGS`              | Claude Code (`CLAUDE_BIN`, `CAMALEAO_MODELO`)                   |
| Ferramentas obrigatórias no currículo | `CAMALEAO_FERRAMENTAS`                                  | Nenhuma                                                         |

- `bloqueadas.json` é uma lista de nomes ou slugs (`["empresa-onde-trabalho"]`). Vale em todas as fontes e de novo na página, logo antes do clique final. Grafia não importa: `Acme Tech`, `ACME-TECH` e `acmetech` são a mesma.
- `cargos.json` tem `cargos` (o que buscar, em qualquer idioma) e `fora` (o que descartar, opcional). Os cargos viram os termos de busca do LinkedIn, da Gupy e da descoberta de empresas, e o filtro do título.
- `cidades.json` é uma lista de cidades (`["Joinville"]`) em que você aceita vaga presencial ou híbrida. O LinkedIn e a Gupy passam a buscar também nelas, além do remoto de sempre, e o filtro só deixa passar a vaga que cita uma das cidades (maiúscula e acento não importam). Sem o arquivo, só vaga remota.
- Arquivo quebrado (JSON inválido, lista vazia) para o robô com uma mensagem dizendo o que corrigir: ele nunca segue em silêncio com regras que você não escolheu.

## Herdado do uso pessoal (a generalizar)

- Captcha assistido e aviso usam SSH para um host (`AUTOAPPLY_SSH_HOST`); no local, trocar por abrir o navegador visível.
