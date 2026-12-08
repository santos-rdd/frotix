import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarLancamentoFinanceiro } from '../src/services/transactionValidation.js';
import { valorParaCentavos } from '../shared/financialRules.js';

test('aceita descrição e valor positivo com separador decimal brasileiro', () => {
  assert.equal(validarLancamentoFinanceiro({
    descricao: 'Combustível',
    valorParcela: '125,50',
  }, 'saida'), null);
});

test('interpreta formatos monetários em centavos sem arredondamento permissivo', () => {
  for (const [valor, centavos] of [
    ['100', 10000],
    ['125,50', 12550],
    ['1.234,56', 123456],
    ['1234.56', 123456],
    ['1.234', 123400],
    ['999999,99', 99999999],
  ]) {
    assert.equal(validarLancamentoFinanceiro({
      descricao: 'Valor',
      valorParcela: valor,
    }, 'entrada'), null, valor);
    assert.equal(valorParaCentavos(valor), centavos, valor);
  }

  for (const valor of ['1,234', '1.2345', 'R$ -5', '1000000', '1,2,3']) {
    assert.equal(valorParaCentavos(valor), null, valor);
  }
  assert.equal(valorParaCentavos(1.001), null);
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
  for (const quantidadeParcelas of ['', '1', '2.5', '2x', '2.0', '2e0', '361']) {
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

test('aplica teto ao total da dívida e exige comprovante a partir de R$ 10.000,00', () => {
  const base = { descricao: 'Financiamento', valorParcela: '500000', quantidadeParcelas: '2' };
  assert.equal(validarLancamentoFinanceiro(base, 'divida').titulo, 'Valor inválido');
  assert.equal(validarLancamentoFinanceiro({
    descricao: 'Financiamento',
    valorParcela: '5000',
    quantidadeParcelas: '2',
  }, 'divida', { exigirDocumento: true }).titulo, 'Comprovante obrigatório');
  assert.equal(validarLancamentoFinanceiro({
    descricao: 'Financiamento',
    valorParcela: '5000',
    quantidadeParcelas: '2',
    anexos: { documentos: [{ uri: 'file:///documento.pdf' }] },
  }, 'divida'), null);

  assert.equal(validarLancamentoFinanceiro({
    descricao: 'Despesa',
    valorParcela: '10000',
  }, 'saida', { exigirDocumento: true }).titulo, 'Comprovante obrigatório');
});
