import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goBackFromLogin, handleLoginHardwareBack } from '../src/navigation/loginBack.js';

function criarNavegacao(rotasIniciais) {
  let rotas = [...rotasIniciais];
  return {
    canGoBack: () => rotas.length > 1,
    goBack: () => { rotas.pop(); },
    reset: ({ routes }) => { rotas = routes.map((route) => route.name); },
    rotas: () => [...rotas],
  };
}

test('login aberto a partir da tela inicial volta para a rota anterior', () => {
  const navigation = criarNavegacao(['Home', 'Login']);

  goBackFromLogin(navigation);

  assert.deepEqual(navigation.rotas(), ['Home']);
});

test('login raiz retorna à tela inicial pública sem enviar GO_BACK', () => {
  const navigation = criarNavegacao(['Login']);
  let goBackCalls = 0;
  navigation.goBack = () => { goBackCalls += 1; };

  goBackFromLogin(navigation);

  assert.deepEqual(navigation.rotas(), ['Home']);
  assert.equal(goBackCalls, 0);
});

test('após expiração, voltar do Login raiz retorna à Home pública, não à autenticada', () => {
  const navigation = criarNavegacao(['HomePage']);
  navigation.reset({ index: 0, routes: [{ name: 'Login' }] });

  goBackFromLogin(navigation);

  assert.deepEqual(navigation.rotas(), ['Home']);
  assert.equal(navigation.rotas().includes('HomePage'), false);
});

test('voltar físico usa o mesmo retorno seguro para a Home quando Login é raiz', () => {
  const navigation = criarNavegacao(['Login']);

  assert.equal(handleLoginHardwareBack(navigation), true);
  assert.deepEqual(navigation.rotas(), ['Home']);
});
