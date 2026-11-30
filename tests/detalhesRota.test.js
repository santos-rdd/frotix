import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarDetalhesDaViagem } from '../src/services/routeDetailsService.js';

test('preserva despesas e dados financeiros ao abrir os detalhes da viagem atual', () => {
  const viagem = {
    id: 'viagem-1',
    status: 'em_transito',
    hodometroInicial: 12500,
    receita: 4800,
    despesas: [{ id: 'despesa-1', descricao: 'Combustível', valor: 650 }],
  };

  assert.deepEqual(montarDetalhesDaViagem(viagem), viagem);
});

test('mapeia o hodômetro inicial legado sem descartar os dados recebidos', () => {
  const viagem = {
    id: 'viagem-2',
    km_inicial: 8300,
    receita: 2900,
    despesas: [],
  };

  assert.deepEqual(montarDetalhesDaViagem(viagem), {
    ...viagem,
    status: 'em_transito',
    hodometroInicial: 8300,
  });
});
