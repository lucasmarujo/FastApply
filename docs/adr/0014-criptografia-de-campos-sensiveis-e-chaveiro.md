# ADR-0014 — Criptografia de campos sensíveis e chaveiro versionado

- **Status:** Aceita com ressalvas
- **Data:** 2026-12-24
- **Decisões relacionadas:** Q7

## Contexto

A Issue #13 exige AES-256-GCM para currículo base, fatos, respostas de perfil e e-mail do recrutador, com a chave fora do banco. O desenho precisa permitir rotação sem integração obrigatória com um KMS de nuvem, porque o deploy é um container em qualquer lugar.

## Decisão

1. Campos sensíveis são criptografados com **AES-256-GCM**.
2. O conjunto de chaves fica em variável de ambiente do servidor, no formato `CHAVES_DADOS` com pares `id:base64`.
3. O chaveiro aceita uma chave atual e a chave anterior durante a rotação.
4. Cada ciphertext guarda o `id` da chave usada, permitindo leitura com a chave anterior e re-encriptação sob a chave atual.
5. A variável é obrigatória na subida; erro de configuração impede o servidor de iniciar.
6. O ambiente de desenvolvimento recebe uma chave de desenvolvimento gerada pelo setup; `.env.example` documenta apenas o nome e o formato da variável, sem segredo real versionado.
7. Não há integração com KMS/secret manager externo no v1; isso fica como evolução opcional sem mudar o contrato de domínio.
8. Chaves, ciphertexts e dados sensíveis nunca são gravados em log, git, fixtures ou respostas de erro.

## Consequências

- Migrações e modelos de dados precisam prever o campo de identificação da chave junto ao ciphertext ou mecanismo equivalente que cumpra a rotação.
- A rotação deve ter procedimento testado: trocar a chave atual, manter a anterior para leitura e re-encriptar os dados sob demanda ou por script.
- Testes devem cobrir chave obrigatória, round-trip, leitura com chave anterior, rotação e rejeição de configuração ausente/inválida.

## Ressalvas

- O nome de cada campo criptografado e o formato exato do envelope de ciphertext serão fixados na implementação/contrato; a decisão de algoritmo, chaveiro versionado e rotação está fechada.
- Este ADR não cria variáveis, código nem migrações nesta etapa.
