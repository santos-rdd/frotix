import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarHodometroFinal } from '../src/services/odometerValidation.js';

test('aceita distância até 3.000 km sem confirmação', () => {
  assert.equal(validarHodometroFinal(999999, 1000000), null);
  assert.equal(validarHodometroFinal(1000, 4000), null);
});

test('solicita confirmação para distâncias acima de 3.000 km', () => {
  const resultado = validarHodometroFinal(1000, 4001);
  assert.equal(resultado.confirmacaoNecessaria, true);
  assert.match(resultado.mensagem, /3\.001 km/);
  assert.equal(validarHodometroFinal(1000, 4001, { confirmarDistanciaElevada: true }), null);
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
