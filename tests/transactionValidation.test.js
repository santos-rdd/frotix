import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarLancamentoFinanceiro } from '../src/services/transactionValidation.js';

test('aceita descrição e valor positivo com separador decimal brasileiro', () => {
  assert.equal(validarLancamentoFinanceiro({
    descricao: 'Combustível',
    valorParcela: '125,50',
  }, 'saida'), null);
});

test('impede avançar com descrição vazia ou valor inválido, zero ou negativo', () => {
  assert.equal(validarLancamentoFinanceiro({
    descricao: '   ',
    valorParcela: '100',
  }, 'saida').titulo, 'Campo obrigatório');

  for (const valorParcela of ['', '0', '0,00', '-1', '12abc', '1,2,3']) {
    assert.equal(validarLancamentoFinanceiro({
      descricao: 'Despesa',
      valorParcela,
    }, 'saida').titulo, 'Valor inválido', valorParcela);
  }
});

test('exige ao menos duas parcelas inteiras para dívidas', () => {
  for (const quantidadeParcelas of ['', '1', '2.5', '2x']) {
    assert.equal(validarLancamentoFinanceiro({
      descricao: 'Financiamento',
      valorParcela: '50',
      quantidadeParcelas,
    }, 'divida').titulo, 'Parcelas', quantidadeParcelas);
  }

  assert.equal(validarLancamentoFinanceiro({
    descricao: 'Financiamento',
    valorParcela: '50',
    quantidadeParcelas: '2',
  }, 'divida'), null);
});
