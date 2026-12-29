# ADR-0023 — Política de notas e modo automático

- **Status:** Aceita
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q20
- **Ressalva:** elegibilidade à automação não garante envio

## Contexto

A Issue #13 define nota `< 6` descarta, `6–7` revisão e modo automático com nota mínima configurável (padrão 8), mas o intervalo entre 7 e 8 ficava indefinido. Notas podem ser decimais. Também era necessário impedir que a configuração da pessoa liberasse automação abaixo do piso de qualidade.

## Decisão

1. A nota oficial é armazenada e comparada em **décimos** (`numeric(3,1)` no banco, sem comparação por ponto flutuante).
2. O comportamento por faixa é:

| Nota | Modo revisão | Modo automático |
| --- | --- | --- |
| Abaixo de 6,0 | Descartar | Descartar |
| De 6,0 até abaixo de `limiar_auto` | Revisão humana | Revisão humana |
| `limiar_auto` ou superior | Revisão humana | Elegível à automação |

3. No modo automático, o limiar configurável é `limiar_auto`, padrão **8,0**, ajustável em décimos pela pessoa e nunca abaixo de **6,0**.
4. De forma explícita:
   - `< 6,0`: descarta nos dois modos;
   - em modo revisão, `>= 6,0`: revisão/aprovação humana;
   - em modo automático, `6,0 <= nota < limiar_auto`: revisão;
   - em modo automático, `nota >= limiar_auto`: elegível à automação.
5. O modo padrão de conta nova é **revisar antes de enviar**; o modo automático exige aceite explícito.
6. Ser elegível à automação **não significa envio garantido**. A candidatura ainda passa por todas as autorizações, verificações de duplicidade, permissões, pausas e limites da API.
7. A nota oficial usada nessas decisões é a do backend, conforme a [ADR-0022](0022-rubrica-declarativa-ats-oficial-e-golden-tests.md); a nota do agente local é auxiliar.

## Consequências

- O backend precisa aplicar a política em décimos de forma consistente e registrar a versão da rubrica.
- O portal precisa permitir configurar o limiar em décimos, com piso 6,0, e deixar claro que elegibilidade não é promessa de envio.
- Testes de limite devem cobrir valores exatamente nas fronteiras 6,0, 7,9, 8,0, limiares personalizados e o piso 6,0.

## Ressalvas

- Onde a configuração do limiar vive no schema/contrato será definido na implementação e no OpenAPI.
- Este ADR não altera código, schema nem telas nesta etapa.
