import { test } from 'node:test';
import assert from 'node:assert/strict';
import { obterSaudacao } from '../src/services/greeting.js';

test('saudação acompanha a hora local', () => {
  assert.equal(obterSaudacao(new Date(2026, 0, 1, 8)), 'Bom dia');
  assert.equal(obterSaudacao(new Date(2026, 0, 1, 14)), 'Boa tarde');
  assert.equal(obterSaudacao(new Date(2026, 0, 1, 22)), 'Boa noite');
});
