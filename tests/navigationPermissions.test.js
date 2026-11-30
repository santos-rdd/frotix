import { test } from 'node:test';
import assert from 'node:assert/strict';
import { podeAcessarTela } from '../src/navigation/permissions.js';

test('motorista acessa telas operacionais e seu próprio perfil', () => {
  for (const tela of [
    'HomePage',
    'Viagens',
    'Veiculos',
    'Rotas',
    'DetalhesRota',
    'userProfile',
    'TransactionForm',
    'Extrato',
    'Dividas',
    'DetalheDivida',
  ]) {
    assert.equal(podeAcessarTela(4, tela), true, tela);
  }
});

test('motorista não acessa telas administrativas ou financeiras globais', () => {
  for (const tela of [
    'GestorHome',
    'CadastroVeiculo',
    'CadastroRota',
    'Manutencao',
    'Relatorios',
    'Categorias',
    'uploadProof',
    'Categorias',
    'RegisterUser',
    'ManageUser',
    'UserDetail',
  ]) {
    assert.equal(podeAcessarTela('4', tela), false, tela);
  }
});

test('gestor mantém as funções de frota e não abre telas financeiras ou de usuários', () => {
  for (const tela of ['Viagens', 'Veiculos', 'Rotas', 'CadastroVeiculo', 'Manutencao', 'Relatorios']) {
    assert.equal(podeAcessarTela(2, tela), true, tela);
  }
  for (const tela of ['TransactionForm', 'Categorias', 'ManageUser']) {
    assert.equal(podeAcessarTela(2, tela), false, tela);
  }
});

test('financeiro mantém as funções financeiras e não abre telas administrativas de frota', () => {
  for (const tela of ['TransactionForm', 'Extrato', 'Dividas', 'Relatorios', 'Categorias']) {
    assert.equal(podeAcessarTela(3, tela), true, tela);
  }
  for (const tela of ['Veiculos', 'CadastroVeiculo', 'Manutencao', 'ManageUser']) {
    assert.equal(podeAcessarTela(3, tela), false, tela);
  }
});

test('gerenciamento de usuários fica restrito ao Admin', () => {
  for (const perfil of [2, 3, 4]) {
    assert.equal(podeAcessarTela(perfil, 'RegisterUser'), false);
    assert.equal(podeAcessarTela(perfil, 'ManageUser'), false);
    assert.equal(podeAcessarTela(perfil, 'UserDetail'), false);
  }
  assert.equal(podeAcessarTela(1, 'ManageUser'), true);
  assert.equal(podeAcessarTela(99, 'HomePage'), false);
});
