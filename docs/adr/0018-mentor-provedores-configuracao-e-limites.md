# ADR-0018 — Mentor: provedores, configuração, limites e resiliência

- **Status:** Aceita com ressalvas
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q12, hard caps, modelos e URLs do Mentor

## Contexto

O Mentor é a única exceção de IA externa no v1: o robô usa IA local, mas o Mentor no portal pode chamar provedores externos. A Issue #13 exige provedor principal, fallback, cotas, teto de tokens, circuit breaker e privacidade no resumo enviado. Sem limites absolutos, uma configuração incorreta pode gerar custo descontrolado ou indisponibilidade.

## Decisão

### Provedores e fallback

1. O provedor principal é **Groq**.
2. O fallback é **OpenRouter**, acionado somente em:
   - timeout;
   - HTTP 429;
   - HTTP 5xx.
3. Não há fallback em erros de autenticação ou configuração (HTTP 401/403).
4. O circuit breaker controla **cada provedor independentemente**. Falha no Groq não abre necessariamente o circuito do OpenRouter.
5. Quando ambos falham, o Mentor usa o fallback determinístico de ATS + gaps, calculado pelo backend conforme a [ADR-0022](0022-rubrica-declarativa-ats-oficial-e-golden-tests.md).

### Padrões iniciais configuráveis

| Parâmetro | Padrão inicial |
| --- | --- |
| Cota por conta/dia | 20 perguntas |
| Tokens de saída por resposta | 1.024 |
| Timeout por chamada | 20 s |
| Circuit breaker | 5 falhas consecutivas |
| Tempo aberto do circuito | 60 s |

Todos os parâmetros são sobrescrevíveis por ambiente, dentro dos hard caps abaixo.

### Hard caps absolutos impostos pelo servidor

6. O servidor valida a configuração na inicialização e rejeita valores acima dos limites absolutos:
   - cota: máximo **100 perguntas/conta/dia**;
   - tokens de saída: máximo **4.096** por resposta;
   - timeout: máximo **60 s**;
   - pergunta: máximo **2.000 caracteres**;
   - resumo enviado ao provedor: máximo **8.000 caracteres**;
   - circuit breaker: máximo **10 falhas em janela de 300 s**.
7. Os hard caps são impostos pelo servidor mesmo que uma variável de ambiente esteja configurada incorretamente.
8. A configuração é validada na inicialização; configuração inválida impede a subida.

### Chaves, modelos e URLs

9. Chaves e modelos são configuração obrigatória de ambiente em produção; não há nome de modelo fixo no código nem segredo no frontend.
10. As URLs oficiais dos provedores ficam como constantes no código.
11. Testes usam um stub local de provedor, sem rede nem chave real.
12. O `.env.example` documenta os nomes das variáveis e deixa os valores vazios.

### Privacidade e observabilidade

13. O prompt enviado ao provedor contém apenas a pergunta e um resumo minimizado: nota ATS, gaps, critérios e estatísticas do funil.
14. Nunca são enviados currículo completo, respostas de perfil, contato ou dados de sessão.
15. O resumo minimizado não contém informação pessoal identificável.
16. Logs de falha não expõem a pergunta nem dados pessoais; registram apenas metadados técnicos necessários.
17. O portal informa que o Mentor usa serviço externo.

## Consequências

- O backend precisa encapsular o cliente de provedor, o circuit breaker independente, a validação de configuração, as cotas e o fallback determinístico.
- Testes devem cobrir fallback apenas em timeout/429/5xx, ausência de fallback em 401/403, circuitos independentes, hard caps e minimização do resumo.

## Ressalvas

- Os nomes exatos das variáveis de ambiente e o formato do resumo minimizado serão fixados no card de implementação/OpenAPI.
- Este ADR não implementa o cliente do Mentor nem altera o frontend nesta etapa.
