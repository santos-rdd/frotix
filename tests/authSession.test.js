import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  apiFetch,
  definirAoExpirarSessao,
  definirLocalAuthentication,
  definirLogoutEmAndamento,
  definirSecureStore,
  carregarCredenciaisLembradas,
  habilitarBiometria,
  limparSessao,
  podeAplicarRestauracaoAutomatica,
  removerCredenciaisLembradas,
  restaurarSessaoPersistida,
  recuperarSessaoBiometrica,
  salvarCredenciaisLembradas,
  salvarSessao,
} from '../src/services/api.js';

function criarSecureStore() {
  const itens = new Map();
  const protegidas = new Set();
  const leiturasProtegidas = [];
  return {
    itens,
    protegidas,
    leiturasProtegidas,
    falharAutenticacaoBiometrica: false,
    async setItemAsync(chave, valor, opcoes) {
      itens.set(chave, valor);
      if (opcoes?.requireAuthentication) protegidas.add(chave);
    },
    async getItemAsync(chave, opcoes) {
      if (opcoes?.requireAuthentication) leiturasProtegidas.push(chave);
      if (opcoes?.requireAuthentication && this.falharAutenticacaoBiometrica) {
        throw new Error('Autenticação cancelada');
      }
      return itens.get(chave) ?? null;
    },
    async deleteItemAsync(chave) { itens.delete(chave); },
  };
}

function configurarBiometria(store, refreshToken) {
  store.itens.set('frotix_biometria_ativa', 'true');
  store.itens.set('frotix_refresh_biometrico', refreshToken);
  store.itens.delete('frotix_refresh_token');
  store.protegidas.add('frotix_refresh_biometrico');
  definirLocalAuthentication({
    async hasHardwareAsync() { return true; },
    async isEnrolledAsync() { return true; },
    async authenticateAsync() { return { success: true }; },
  });
}

async function prepararSessaoPersistida(store, sessao) {
  await limparSessao();
  store.itens.set('frotix_access_token', sessao.access_token);
  if (sessao.refresh_token) store.itens.set('frotix_refresh_token', sessao.refresh_token);
}

const respostaJson = (dados, status = 200) =>
  new Response(JSON.stringify(dados), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const tokenComClaims = (claims) =>
  `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;

function criarRefreshPendente() {
  let sinalizarInicio;
  let resolverResposta;
  const iniciado = new Promise((resolve) => { sinalizarInicio = resolve; });
  const respostaPendente = new Promise((resolve) => { resolverResposta = resolve; });
  return {
    iniciado,
    responder: (resposta) => resolverResposta(resposta),
    buscar: async () => {
      sinalizarInicio();
      return respostaPendente;
    },
  };
}

test('login recém-concluído impede a restauração automática no retorno ao primeiro plano', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await limparSessao();
  assert.equal(podeAplicarRestauracaoAutomatica(), true);

  const accessToken = tokenComClaims({ sub: 'user-1', perfil: 4, exp: 9999999999 });
  await salvarSessao({
    access_token: accessToken,
    refresh_token: 'refresh-login',
  });

  assert.equal(podeAplicarRestauracaoAutomatica(), false);
  assert.equal(store.itens.get('frotix_access_token'), accessToken);
  assert.equal(store.itens.get('frotix_refresh_token'), 'refresh-login');

  await limparSessao();
  assert.equal(podeAplicarRestauracaoAutomatica(), true);
});

test('resultado de restauração anterior não pode substituir login concluído durante a operação', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await prepararSessaoPersistida(store, {
    access_token: tokenComClaims({ sub: 'user-old', perfil: 2, exp: 9999999999 }),
    refresh_token: 'refresh-anterior',
  });

  let sinalizarLeitura;
  let liberarLeitura;
  const leituraIniciada = new Promise((resolve) => { sinalizarLeitura = resolve; });
  const leituraPendente = new Promise((resolve) => { liberarLeitura = resolve; });
  const getItemOriginal = store.getItemAsync.bind(store);
  store.getItemAsync = async (chave, opcoes) => {
    if (chave === 'frotix_biometria_ativa') {
      sinalizarLeitura();
      await leituraPendente;
    }
    return getItemOriginal(chave, opcoes);
  };

  const restauracao = restaurarSessaoPersistida();
  await leituraIniciada;
  await salvarSessao({
    access_token: tokenComClaims({ sub: 'user-new', perfil: 4, exp: 9999999999 }),
    refresh_token: 'refresh-novo',
  });
  liberarLeitura();

  assert.deepEqual(await restauracao, { status: 'reauth-required' });
  assert.equal(podeAplicarRestauracaoAutomatica(), false);
  assert.equal(store.itens.get('frotix_access_token'), tokenComClaims({
    sub: 'user-new',
    perfil: 4,
    exp: 9999999999,
  }));
  assert.equal(store.itens.get('frotix_refresh_token'), 'refresh-novo');
});

test('refresh biométrico antigo não limpa a sessão de um login concluído', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await prepararSessaoPersistida(store, {
    access_token: tokenComClaims({ sub: 'user-old', perfil: 2, exp: 9999999999 }),
    refresh_token: 'refresh-anterior',
  });
  configurarBiometria(store, 'refresh-anterior');
  const refreshPendente = criarRefreshPendente();
  globalThis.fetch = refreshPendente.buscar;
  let expiracaoNotificada = false;
  definirAoExpirarSessao(() => { expiracaoNotificada = true; });

  const restauracao = recuperarSessaoBiometrica();
  await refreshPendente.iniciado;
  const accessTokenNovo = tokenComClaims({ sub: 'user-new', perfil: 4, exp: 9999999999 });
  await salvarSessao({
    access_token: accessTokenNovo,
    refresh_token: 'refresh-novo',
  });
  refreshPendente.responder(respostaJson({ erro: 'inválido' }, 401));

  assert.equal((await restauracao).status, 'superseded');
  assert.equal(store.itens.get('frotix_access_token'), accessTokenNovo);
  assert.equal(store.itens.get('frotix_refresh_token'), 'refresh-novo');
  assert.equal(expiracaoNotificada, false);
});

test('resposta biométrica antiga não grava tokens sobre um login concluído', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await prepararSessaoPersistida(store, {
    access_token: tokenComClaims({ sub: 'user-old', perfil: 2, exp: 9999999999 }),
    refresh_token: 'refresh-anterior',
  });
  configurarBiometria(store, 'refresh-anterior');
  const refreshPendente = criarRefreshPendente();
  globalThis.fetch = refreshPendente.buscar;

  const restauracao = recuperarSessaoBiometrica();
  await refreshPendente.iniciado;
  const accessTokenNovo = tokenComClaims({ sub: 'user-new', perfil: 4, exp: 9999999999 });
  await salvarSessao({
    access_token: accessTokenNovo,
    refresh_token: 'refresh-novo',
  });
  refreshPendente.responder(respostaJson({
    sessao: {
      access_token: tokenComClaims({ sub: 'user-old', perfil: 2, exp: 9999999999 }),
      refresh_token: 'refresh-rotacionado-antigo',
    },
  }));

  assert.equal((await restauracao).status, 'superseded');
  assert.equal(store.itens.get('frotix_access_token'), accessTokenNovo);
  assert.equal(store.itens.get('frotix_refresh_token'), 'refresh-novo');
});

test('restauração exige biometria antes de renovar e liberar uma sessão armazenada', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await prepararSessaoPersistida(store, {
    access_token: tokenComClaims({ sub: 'user-1', perfil: 2, exp: 9999999999 }),
    refresh_token: 'refresh-salvo',
  });
  configurarBiometria(store, 'refresh-salvo');
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/auth\/refresh$/);
    return respostaJson({
      sucesso: true,
      usuario: { id: 'user-1', nome: 'Gestor', role: 2 },
      sessao: {
        access_token: tokenComClaims({ sub: 'user-1', perfil: 2, exp: 9999999999 }),
        refresh_token: 'refresh-rotacionado',
      },
    });
  };

  assert.deepEqual(await restaurarSessaoPersistida(), {
    status: 'success',
    usuario: { id: 'user-1', nome: 'Gestor', role: 2 },
  });
  assert.deepEqual(store.leiturasProtegidas, ['frotix_refresh_biometrico']);
  assert.equal(store.itens.get('frotix_refresh_biometrico'), 'refresh-rotacionado');
  assert.equal(store.itens.has('frotix_refresh_token'), false);
});

test('restaurações concorrentes compartilham uma única solicitação biométrica', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await prepararSessaoPersistida(store, {
    access_token: tokenComClaims({ sub: 'user-1', perfil: 2, exp: 9999999999 }),
    refresh_token: 'refresh-salvo',
  });
  configurarBiometria(store, 'refresh-salvo');
  let verificacoesDeHardware = 0;
  definirLocalAuthentication({
    async hasHardwareAsync() { verificacoesDeHardware += 1; return true; },
    async isEnrolledAsync() { return true; },
  });
  let chamadasRefresh = 0;
  globalThis.fetch = async () => {
    chamadasRefresh += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return respostaJson({
      usuario: { id: 'user-1', nome: 'Gestor', role: 2 },
      sessao: {
        access_token: tokenComClaims({ sub: 'user-1', perfil: 2, exp: 9999999999 }),
        refresh_token: 'refresh-rotacionado',
      },
    });
  };

  const resultados = await Promise.all([
    restaurarSessaoPersistida(),
    restaurarSessaoPersistida(),
  ]);
  assert.deepEqual(resultados.map((resultado) => resultado.status), ['success', 'success']);
  assert.equal(verificacoesDeHardware, 1);
  assert.equal(store.leiturasProtegidas.length, 1);
  assert.equal(chamadasRefresh, 1);
});

test('sessão sem biometria configurada exige login e não valida nem restaura o token direto', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  const token = tokenComClaims({ sub: 'user-1', perfil: 2, exp: 9999999999 });
  await prepararSessaoPersistida(store, {
    access_token: token,
    refresh_token: 'refresh-sem-bio',
  });
  assert.equal(podeAplicarRestauracaoAutomatica(), true);
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    return respostaJson({ usuario: { id: 'user-1', role: 2 } });
  };

  assert.deepEqual(await restaurarSessaoPersistida(), { status: 'reauth-required' });
  assert.equal(chamadas, 0);
  assert.equal(store.itens.get('frotix_access_token'), token);
});

test('renova token durante a restauração somente depois da autenticação biométrica', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await prepararSessaoPersistida(store, {
    access_token: tokenComClaims({ sub: 'user-1', perfil: 2, exp: 1 }),
    refresh_token: 'refresh-anterior',
  });
  configurarBiometria(store, 'refresh-anterior');

  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/auth/refresh')) {
      return respostaJson({
        usuario: { id: 'user-1', nome: 'Gestor', role: 2 },
        sessao: {
          access_token: tokenComClaims({ sub: 'user-1', perfil: 2, exp: 9999999999 }),
          refresh_token: 'refresh-novo',
        },
      });
    }
    assert.fail('A restauração não deve consultar a sessão sem autenticação biométrica.');
  };

  const resultado = await restaurarSessaoPersistida();
  assert.equal(resultado.status, 'success');
  assert.equal(store.itens.get('frotix_refresh_biometrico'), 'refresh-novo');
});

test('mantém sessão offline somente após autenticação biométrica bem-sucedida', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  const token = tokenComClaims({ sub: 'user-1', perfil: 4, nome: 'Motorista', exp: 9999999999 });
  await prepararSessaoPersistida(store, {
    access_token: token,
    refresh_token: 'refresh-atual',
  });
  configurarBiometria(store, 'refresh-atual');
  globalThis.fetch = async () => { throw new Error('offline'); };

  assert.deepEqual(await restaurarSessaoPersistida(), {
    status: 'offline',
    usuario: { id: 'user-1', nome: 'Motorista', role: 4 },
  });
  assert.equal(store.itens.get('frotix_access_token'), token);
  assert.equal(store.itens.get('frotix_refresh_biometrico'), 'refresh-atual');
});

test('falha biométrica exige login e não libera uma sessão local válida', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  const token = tokenComClaims({ sub: 'user-1', perfil: 2, exp: 9999999999 });
  await prepararSessaoPersistida(store, {
    access_token: token,
    refresh_token: 'refresh-atual',
  });
  configurarBiometria(store, 'refresh-atual');
  store.falharAutenticacaoBiometrica = true;
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    return respostaJson({ sucesso: true });
  };

  assert.deepEqual(await restaurarSessaoPersistida(), { status: 'reauth-required' });
  assert.equal(chamadas, 0);
  assert.equal(store.itens.get('frotix_access_token'), token);
});

test('falha ao consultar o SecureStore exige login e não renova a sessão', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await prepararSessaoPersistida(store, {
    access_token: tokenComClaims({ sub: 'user-1', perfil: 2, exp: 9999999999 }),
    refresh_token: 'refresh-atual',
  });
  configurarBiometria(store, 'refresh-atual');
  const obterItemOriginal = store.getItemAsync.bind(store);
  store.getItemAsync = async (chave, opcoes) => {
    if (chave === 'frotix_biometria_ativa') throw new Error('SecureStore indisponível');
    return obterItemOriginal(chave, opcoes);
  };
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    return respostaJson({ sucesso: true });
  };

  assert.deepEqual(await restaurarSessaoPersistida(), { status: 'reauth-required' });
  assert.equal(chamadas, 0);
  assert.equal(store.itens.get('frotix_access_token') !== undefined, true);
});

test('biometria indisponível não libera sessão e permite reautenticação por senha', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await prepararSessaoPersistida(store, {
    access_token: tokenComClaims({ sub: 'user-1', perfil: 2, exp: 9999999999 }),
    refresh_token: 'refresh-atual',
  });
  configurarBiometria(store, 'refresh-atual');
  definirLocalAuthentication({
    async hasHardwareAsync() { return false; },
    async isEnrolledAsync() { return false; },
  });

  assert.deepEqual(await restaurarSessaoPersistida(), { status: 'reauth-required' });
  assert.equal(store.leiturasProtegidas.length, 0);
});

test('refresh biométrico inválido limpa sessão e mantém credenciais lembradas', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await prepararSessaoPersistida(store, {
    access_token: tokenComClaims({ sub: 'user-1', perfil: 2, exp: 1 }),
    refresh_token: 'refresh-atual',
  });
  configurarBiometria(store, 'refresh-atual');
  await salvarCredenciaisLembradas('user@example.test', 'senha-segura');
  globalThis.fetch = async () => respostaJson({ erro: 'inválido' }, 401);

  assert.deepEqual(await restaurarSessaoPersistida(), { status: 'invalid' });
  assert.equal(store.itens.has('frotix_access_token'), false);
  assert.equal(store.itens.has('frotix_credenciais_salvas'), true);
});

test('renova concorrente uma vez, persiste a rotação e repete cada requisição no máximo uma vez', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await salvarSessao({ access_token: 'access-antigo', refresh_token: 'refresh-antigo' });

  let chamadasRefresh = 0;
  const chamadasProtegidas = new Map();
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith('/auth/refresh')) {
      chamadasRefresh += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return respostaJson({
        usuario: { id: 'user-1', role: 4 },
        token: 'access-novo',
        sessao: {
          access_token: 'access-novo',
          refresh_token: 'refresh-novo',
        },
      });
    }

    const caminho = String(url).split('/').pop();
    chamadasProtegidas.set(caminho, (chamadasProtegidas.get(caminho) || 0) + 1);
    if (options.headers.Authorization === 'Bearer access-antigo') {
      return respostaJson({ erro: 'expirado' }, 401);
    }
    return respostaJson({ sucesso: true });
  };

  const respostas = await Promise.all([
    apiFetch('/frota/veiculos'),
    apiFetch('/frota/rotas'),
  ]);
  assert.deepEqual(respostas.map((resposta) => resposta.status), [200, 200]);
  assert.equal(chamadasRefresh, 1);
  assert.deepEqual([...chamadasProtegidas.values()], [2, 2]);
  assert.equal(store.itens.get('frotix_access_token'), 'access-novo');
  assert.equal(store.itens.get('frotix_refresh_token'), 'refresh-novo');

  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith('/auth/refresh')) {
      chamadasRefresh += 1;
      return respostaJson({ erro: 'expirado' }, 401);
    }
    return respostaJson({ erro: 'expirado' }, 401);
  };
  const repetida = await apiFetch('/frota/veiculos');
  assert.equal(repetida.status, 401);
  assert.equal(chamadasRefresh, 2);
});

test('requisição financeira não é repetida com a sessão de outra conta após logout', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  const tokenA = tokenComClaims({ sub: 'user-a', perfil: 1, exp: 9999999999 });
  const tokenB = tokenComClaims({ sub: 'user-b', perfil: 1, exp: 9999999999 });
  await salvarSessao({ access_token: tokenA, refresh_token: 'refresh-a' });
  definirLogoutEmAndamento(false);

  let iniciarRequisicao;
  let responderRequisicao;
  const requisicaoIniciada = new Promise((resolve) => { iniciarRequisicao = resolve; });
  const respostaPendente = new Promise((resolve) => { responderRequisicao = resolve; });
  const chamadas = [];
  globalThis.fetch = async (url, options = {}) => {
    chamadas.push({ url: String(url), authorization: options.headers.Authorization });
    iniciarRequisicao();
    return respostaPendente;
  };

  const requisicao = apiFetch('/financeiro/transacoes', {
    method: 'POST',
    body: { usuarioId: 'user-a' },
    expectedUserId: 'user-a',
  });
  await requisicaoIniciada;
  await salvarSessao({ access_token: tokenB, refresh_token: 'refresh-b' });
  responderRequisicao(respostaJson({ erro: 'sessão encerrada' }, 401));

  const resposta = await requisicao;
  assert.equal(resposta.status, 401);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].authorization, `Bearer ${tokenA}`);

  globalThis.fetch = async () => {
    throw new Error('A requisição não deve ser enviada com proprietário divergente.');
  };
  await assert.rejects(
    apiFetch('/financeiro/transacoes', {
      method: 'POST',
      body: { usuarioId: 'user-a' },
      expectedUserId: 'user-a',
    }),
    (error) => error.status === 403 && error.codigo === 'USUARIO_DIVERGENTE'
  );
});

test('requisição de sincronização com timeout aborta a espera HTTP', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await salvarSessao({
    access_token: tokenComClaims({ sub: 'user-timeout', perfil: 1, exp: 9999999999 }),
    refresh_token: 'refresh-timeout',
  });
  let sinal = null;
  globalThis.fetch = async (_url, options = {}) => {
    sinal = options.signal;
    return new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => {
        const erro = new Error('aborted');
        erro.name = 'AbortError';
        reject(erro);
      }, { once: true });
    });
  };

  await assert.rejects(
    apiFetch('/financeiro/transacoes', {
      method: 'POST',
      expectedUserId: 'user-timeout',
      timeoutMs: 10,
    }),
    (error) => error.name === 'AbortError'
  );
  assert.equal(sinal.aborted, true);
});

test('falha temporária de refresh preserva tokens locais e não encerra a sessão', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await salvarSessao({ access_token: 'access-atual', refresh_token: 'refresh-atual' });
  let expiracaoNotificada = false;
  definirAoExpirarSessao(() => { expiracaoNotificada = true; });
  globalThis.fetch = async (url) =>
    String(url).endsWith('/auth/refresh')
      ? respostaJson({ erro: 'indisponível' }, 503)
      : respostaJson({ erro: 'expirado' }, 401);

  const resposta = await apiFetch('/frota/veiculos');
  assert.equal(resposta.status, 401);
  assert.equal(store.itens.get('frotix_access_token'), 'access-atual');
  assert.equal(store.itens.get('frotix_refresh_token'), 'refresh-atual');
  assert.equal(expiracaoNotificada, false);
});

test('refresh confirmado inválido limpa tokens de sessão e notifica o app', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await salvarSessao({ access_token: 'access-atual', refresh_token: 'refresh-atual' });
  let expiracaoNotificada = false;
  definirAoExpirarSessao(() => { expiracaoNotificada = true; });
  globalThis.fetch = async (url) =>
    String(url).endsWith('/auth/refresh')
      ? respostaJson({ erro: 'inválido' }, 401)
      : respostaJson({ erro: 'expirado' }, 401);

  const resposta = await apiFetch('/frota/veiculos');
  assert.equal(resposta.status, 401);
  assert.equal(store.itens.has('frotix_access_token'), false);
  assert.equal(store.itens.has('frotix_refresh_token'), false);
  assert.equal(expiracaoNotificada, true);
});

test('logout em andamento impede que uma resposta 401 inicie refresh', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await salvarSessao({ access_token: 'access-atual', refresh_token: 'refresh-atual' });
  const chamadas = [];
  globalThis.fetch = async (url) => {
    chamadas.push(String(url));
    return new Response(null, { status: 204 });
  };

  definirLogoutEmAndamento(true);
  try {
    assert.equal((await apiFetch('/auth/logout', { method: 'POST' })).status, 204);
    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0].endsWith('/auth/logout'), true);
  } finally {
    definirLogoutEmAndamento(false);
  }
});

test('Salvar senha mantém credenciais em SecureStore e a desmarcação as remove', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await salvarCredenciaisLembradas('motorista@frotix.com', 'senha-segura');
  assert.deepEqual(await carregarCredenciaisLembradas(), {
    email: 'motorista@frotix.com',
    senha: 'senha-segura',
  });
  assert.equal(store.itens.has('frotix_credenciais_salvas'), true);
  await removerCredenciaisLembradas();
  assert.equal(await carregarCredenciaisLembradas(), null);
});

test('limpeza da sessão não remove credenciais lembradas', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await salvarSessao({ access_token: 'access-atual', refresh_token: 'refresh-atual' });
  await salvarCredenciaisLembradas('motorista@frotix.com', 'senha-segura');
  await limparSessao();
  assert.equal(store.itens.has('frotix_access_token'), false);
  assert.equal(store.itens.has('frotix_refresh_token'), false);
  assert.ok(await carregarCredenciaisLembradas());
});

test('biometria habilitada protege o refresh token e renova a sessão antes de autenticar', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await salvarSessao({ access_token: 'access-antigo', refresh_token: 'refresh-antigo' });
  definirLocalAuthentication({
    async hasHardwareAsync() { return true; },
    async isEnrolledAsync() { return true; },
    async authenticateAsync() { return { success: true }; },
  });
  assert.deepEqual(await habilitarBiometria('refresh-antigo'), { status: 'enabled' });
  assert.equal(store.itens.has('frotix_refresh_token'), false);
  assert.equal(store.protegidas.has('frotix_refresh_biometrico'), true);

  globalThis.fetch = async () => respostaJson({
    usuario: { id: 'motorista-1', role: 4 },
    token: 'access-renovado',
    sessao: {
      access_token: 'access-renovado',
      refresh_token: 'refresh-renovado',
    },
  });
  const resultado = await recuperarSessaoBiometrica();
  assert.equal(resultado.status, 'success');
  assert.equal(resultado.data.usuario.role, 4);
  assert.equal(store.itens.get('frotix_refresh_biometrico'), 'refresh-renovado');
  assert.equal(store.itens.get('frotix_access_token'), 'access-renovado');
  assert.equal(store.protegidas.has('frotix_refresh_biometrico'), true);
});

test('cancelar biometria mantém a credencial e permite o login tradicional', async () => {
  const store = criarSecureStore();
  definirSecureStore(store);
  await limparSessao();
  store.itens.set('frotix_biometria_ativa', 'true');
  store.itens.set('frotix_refresh_biometrico', 'refresh-protegido');
  store.falharAutenticacaoBiometrica = true;
  definirLocalAuthentication({
    async hasHardwareAsync() { return true; },
    async isEnrolledAsync() { return true; },
  });

  const resultado = await recuperarSessaoBiometrica();
  assert.equal(resultado.status, 'cancelled');
  assert.equal(store.itens.get('frotix_biometria_ativa'), 'true');
  assert.equal(store.itens.get('frotix_refresh_biometrico'), 'refresh-protegido');
});
