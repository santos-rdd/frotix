import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarHodometroFinal } from '../src/services/odometerValidation.js';

test('aceita hodômetro final maior que o inicial, sem impor teto arbitrário', () => {
  assert.equal(validarHodometroFinal(999999, 1000000), null);
});

test('rejeita valor final não numérico, negativo ou que não avance o hodômetro', () => {
  for (const final of [NaN, -1, 1200, 1199]) {
    assert.ok(validarHodometroFinal(1200, final));
  }
});

test('rejeita hodômetro inicial inválido', () => {
  assert.match(validarHodometroFinal(-1, 10).mensagem, /inicial/);
  assert.match(validarHodometroFinal(NaN, 10).mensagem, /inicial/);
});
