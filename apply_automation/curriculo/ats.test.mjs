import { test } from 'node:test'
import assert from 'node:assert/strict'
import { avaliar, lerDaRubrica, RUBRICA } from './ats.mjs'

// Os mesmos casos dos testes da API: se um dos dois cálculos mudar sozinho, um dos testes falha.
for (const { nome, tex, vagas, esperado } of lerDaRubrica('cases.json')) {
  test(`mesma nota da API: ${nome}`, () => assert.deepEqual(avaliar(tex, vagas), esperado))
}

test('a avaliação diz a versão das regras', () => {
  assert.equal(avaliar('Ana', []).versao, RUBRICA.versao)
  assert.equal(avaliar('', []).versao, RUBRICA.versao)
})
