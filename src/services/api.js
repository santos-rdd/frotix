import { API_URL } from '../config/api.js';

const CHAVE_ACCESS_TOKEN = 'frotix_access_token';
const CHAVE_REFRESH_TOKEN = 'frotix_refresh_token';
const CHAVE_REFRESH_BIOMETRICO = 'frotix_refresh_biometrico';
const CHAVE_BIOMETRIA_ATIVA = 'frotix_biometria_ativa';
const CHAVE_CREDENCIAIS_SALVAS = 'frotix_credenciais_salvas';
const OPCAO_BIOMETRIA = {
  requireAuthentication: true,
  authenticationPrompt: 'Autentique-se para acessar sua conta Frotix.',
};

let tokenAtual = null;
let refreshTokenAtual = null;
let biometriaAtiva = false;
let aoExpirarSessao = null;
let logoutEmAndamento = false;
let sessaoAutenticadaNestaExecucao = false;
let versaoSessao = 0;
let promessaRefresh = null;
let versaoPromessaRefresh = null;
let promessaBiometria = null;
let instanciaSecureStore = null;
let instanciaLocalAuthentication = null;

export function definirSecureStore(instancia) {
  instanciaSecureStore = instancia;
}

export function definirLocalAuthentication(instancia) {
  instanciaLocalAuthentication = instancia;
}

async function obterSecureStore(opcional = false) {
  if (instanciaSecureStore) return instanciaSecureStore;
  try {
    const mod = await import('expo-secure-store');
    return mod.default || mod;
  } catch (error) {
    if (opcional) return null;
    throw new Error('O armazenamento seguro não está disponível neste dispositivo.', { cause: error });
  }
}

async function obterLocalAuthentication() {
  if (instanciaLocalAuthentication) return instanciaLocalAuthentication;
  return import('expo-local-authentication');
}

export async function salvarToken(token) {
  versaoSessao += 1;
  tokenAtual = token || null;
  const secureStore = await obterSecureStore();
  if (token) {
    await secureStore.setItemAsync(CHAVE_ACCESS_TOKEN, token);
  } else {
    await secureStore.deleteItemAsync(CHAVE_ACCESS_TOKEN);
  }
}

export async function salvarSessao(sessao) {
  const accessToken = sessao?.access_token;
  if (typeof accessToken !== 'string' || !accessToken) {
    throw new Error('A resposta de autenticação não contém um access token válido.');
  }
  versaoSessao += 1;
  sessaoAutenticadaNestaExecucao = false;
  if (typeof sessao.refresh_token !== 'string' || !sessao.refresh_token) {
    await salvarToken(accessToken);
    sessaoAutenticadaNestaExecucao = true;
    return;
  }

  const secureStore = await obterSecureStore();
  tokenAtual = accessToken;
  refreshTokenAtual = sessao.refresh_token;
  biometriaAtiva = false;

  await secureStore.deleteItemAsync(CHAVE_BIOMETRIA_ATIVA);
  await secureStore.deleteItemAsync(CHAVE_REFRESH_BIOMETRICO);
  await secureStore.setItemAsync(CHAVE_REFRESH_TOKEN, sessao.refresh_token);
  await secureStore.setItemAsync(CHAVE_ACCESS_TOKEN, accessToken);
  sessaoAutenticadaNestaExecucao = true;
}

async function salvarSessaoRotacionada(sessao, versaoEsperada) {
  const accessToken = sessao?.access_token;
  const refreshToken = sessao?.refresh_token;
  if (typeof accessToken !== 'string' || !accessToken ||
      typeof refreshToken !== 'string' || !refreshToken ||
      versaoSessao !== versaoEsperada) {
    return false;
  }

  const protegerBiometricamente = biometriaAtiva;
  const secureStore = await obterSecureStore();
  if (versaoSessao !== versaoEsperada) return false;

  if (protegerBiometricamente) {
    await secureStore.setItemAsync(CHAVE_REFRESH_BIOMETRICO, refreshToken, OPCAO_BIOMETRIA);
    if (versaoSessao !== versaoEsperada) return false;
    await secureStore.deleteItemAsync(CHAVE_REFRESH_TOKEN);
  } else {
    await secureStore.setItemAsync(CHAVE_REFRESH_TOKEN, refreshToken);
  }
  if (versaoSessao !== versaoEsperada) return false;
  await secureStore.setItemAsync(CHAVE_ACCESS_TOKEN, accessToken);
  if (versaoSessao !== versaoEsperada) return false;
  tokenAtual = accessToken;
  refreshTokenAtual = refreshToken;
  return true;
}

export async function carregarToken() {
  if (tokenAtual) return tokenAtual;
  const secureStore = await obterSecureStore(true);
  tokenAtual = await secureStore?.getItemAsync(CHAVE_ACCESS_TOKEN) || null;
  return tokenAtual;
}

async function carregarRefreshToken() {
  if (refreshTokenAtual) return refreshTokenAtual;
  const secureStore = await obterSecureStore();
  biometriaAtiva = (await secureStore.getItemAsync(CHAVE_BIOMETRIA_ATIVA)) === 'true';
  refreshTokenAtual = biometriaAtiva
    ? await secureStore.getItemAsync(CHAVE_REFRESH_BIOMETRICO, OPCAO_BIOMETRIA)
    : await secureStore.getItemAsync(CHAVE_REFRESH_TOKEN);
  return refreshTokenAtual;
}

export async function limparSessao() {
  const versaoLimpeza = ++versaoSessao;
  tokenAtual = null;
  refreshTokenAtual = null;
  biometriaAtiva = false;
  sessaoAutenticadaNestaExecucao = false;
  const secureStore = await obterSecureStore();
  if (versaoSessao !== versaoLimpeza) return;
  await Promise.all([
    secureStore.deleteItemAsync(CHAVE_ACCESS_TOKEN),
    secureStore.deleteItemAsync(CHAVE_REFRESH_TOKEN),
    secureStore.deleteItemAsync(CHAVE_REFRESH_BIOMETRICO),
    secureStore.deleteItemAsync(CHAVE_BIOMETRIA_ATIVA),
  ]);
}

export async function salvarCredenciaisLembradas(email, senha) {
  if (!email || !senha) {
    throw new Error('E-mail e senha são necessários para salvar as credenciais.');
  }
  const secureStore = await obterSecureStore();
  await secureStore.setItemAsync(
    CHAVE_CREDENCIAIS_SALVAS,
    JSON.stringify({ email, senha })
  );
}

export async function carregarCredenciaisLembradas() {
  const secureStore = await obterSecureStore();
  const valor = await secureStore.getItemAsync(CHAVE_CREDENCIAIS_SALVAS);
  if (!valor) return null;

  try {
    const credenciais = JSON.parse(valor);
    return credenciais?.email && credenciais?.senha ? credenciais : null;
  } catch {
    await secureStore.deleteItemAsync(CHAVE_CREDENCIAIS_SALVAS);
    return null;
  }
}

export async function removerCredenciaisLembradas() {
  const secureStore = await obterSecureStore();
  await secureStore.deleteItemAsync(CHAVE_CREDENCIAIS_SALVAS);
}

export async function removerCredenciaisDeAutenticacao() {
  const resultados = await Promise.allSettled([
    limparSessao(),
    removerCredenciaisLembradas(),
  ]);
  if (resultados.some((resultado) => resultado.status === 'rejected')) {
    throw new Error('Não foi possível remover todas as credenciais locais.');
  }
}

export async function biometriaConfigurada() {
  const secureStore = await obterSecureStore();
  return (await secureStore.getItemAsync(CHAVE_BIOMETRIA_ATIVA)) === 'true';
}

export async function habilitarBiometria(refreshToken) {
  const localAuth = await obterLocalAuthentication();
  const [hardware, cadastrada] = await Promise.all([
    localAuth.hasHardwareAsync(),
    localAuth.isEnrolledAsync(),
  ]);
  if (!hardware || !cadastrada) return { status: 'unavailable' };

  const resultado = await localAuth.authenticateAsync({
    promptMessage: 'Confirme sua identidade para ativar o acesso biométrico.',
    cancelLabel: 'Agora não',
    disableDeviceFallback: true,
  });
  if (!resultado.success) return { status: 'cancelled' };

  const secureStore = await obterSecureStore();
  await secureStore.setItemAsync(CHAVE_REFRESH_BIOMETRICO, refreshToken, OPCAO_BIOMETRIA);
  await secureStore.setItemAsync(CHAVE_BIOMETRIA_ATIVA, 'true');
  await secureStore.deleteItemAsync(CHAVE_REFRESH_TOKEN);
  refreshTokenAtual = refreshToken;
  biometriaAtiva = true;
  return { status: 'enabled' };
}

async function renovarComRefreshToken(refreshToken, versaoEsperada = versaoSessao) {
  if (versaoSessao !== versaoEsperada) return { status: 'superseded' };
  if (promessaRefresh && versaoPromessaRefresh === versaoEsperada) return promessaRefresh;

  const promessa = (async () => {
    if (logoutEmAndamento) return { status: 'logout' };

    let resposta;
    try {
      resposta = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
    } catch {
      return { status: 'unavailable' };
    }

    if (versaoSessao !== versaoEsperada) return { status: 'superseded' };
    if (resposta.status === 401) {
      try {
        await limparSessao();
      } finally {
        if (versaoSessao === versaoEsperada + 1) aoExpirarSessao?.();
      }
      return versaoSessao === versaoEsperada + 1
        ? { status: 'invalid' }
        : { status: 'superseded' };
    }
    if (!resposta.ok) {
      return { status: 'unavailable' };
    }

    let dados;
    try {
      dados = await resposta.json();
    } catch {
      return { status: 'unavailable' };
    }
    if (versaoSessao !== versaoEsperada) return { status: 'superseded' };
    if (!await salvarSessaoRotacionada(dados?.sessao, versaoEsperada)) {
      if (versaoSessao !== versaoEsperada) return { status: 'superseded' };
      return { status: 'unavailable' };
    }
    return {
      status: 'success',
      token: dados.sessao.access_token,
      data: dados,
    };
  })();

  promessaRefresh = promessa;
  versaoPromessaRefresh = versaoEsperada;
  try {
    return await promessa;
  } finally {
    if (promessaRefresh === promessa) {
      promessaRefresh = null;
      versaoPromessaRefresh = null;
    }
  }
}

export async function recuperarSessaoBiometrica() {
  if (promessaBiometria) return promessaBiometria;

  promessaBiometria = (async () => {
    const versaoInicio = versaoSessao;
    if (!await biometriaConfigurada()) {
      return versaoSessao === versaoInicio
        ? { status: 'not-configured' }
        : { status: 'superseded' };
    }

    const localAuth = await obterLocalAuthentication();
    const [hardware, cadastrada] = await Promise.all([
      localAuth.hasHardwareAsync(),
      localAuth.isEnrolledAsync(),
    ]);
    if (versaoSessao !== versaoInicio) return { status: 'superseded' };
    if (!hardware || !cadastrada) {
      return { status: 'unavailable' };
    }

    let refreshToken;
    try {
      const secureStore = await obterSecureStore();
      refreshToken = await secureStore.getItemAsync(CHAVE_REFRESH_BIOMETRICO, OPCAO_BIOMETRIA);
    } catch {
      return versaoSessao === versaoInicio
        ? { status: 'cancelled' }
        : { status: 'superseded' };
    }
    if (versaoSessao !== versaoInicio) return { status: 'superseded' };
    if (!refreshToken) {
      const secureStore = await obterSecureStore();
      if (versaoSessao !== versaoInicio) return { status: 'superseded' };
      await secureStore.deleteItemAsync(CHAVE_REFRESH_BIOMETRICO);
      await secureStore.deleteItemAsync(CHAVE_BIOMETRIA_ATIVA);
      biometriaAtiva = false;
      return { status: 'unavailable' };
    }

    refreshTokenAtual = refreshToken;
    biometriaAtiva = true;
    const resultado = await renovarComRefreshToken(refreshToken, versaoInicio);
    if (resultado.status === 'superseded') return resultado;
    return { ...resultado, biometriaAutenticada: true };
  })();

  const tentativa = promessaBiometria;
  try {
    return await tentativa;
  } finally {
    if (promessaBiometria === tentativa) promessaBiometria = null;
  }
}

export function definirLogoutEmAndamento(valor) {
  logoutEmAndamento = Boolean(valor);
}

export function podeAplicarRestauracaoAutomatica() {
  return !sessaoAutenticadaNestaExecucao;
}


export function definirAoExpirarSessao(fn) {
  aoExpirarSessao = fn;
}

async function fetchComToken(caminho, opcoes, token) {
  const headers = { ...(opcoes.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;

  let body = opcoes.body;
  const ehForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !ehForm && typeof body !== 'string') {
    body = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  }

  return fetch(`${API_URL}${caminho}`, { ...opcoes, headers, body });
}





export async function apiFetch(caminho, opcoes = {}) {
  const {
    naoRenovarSessao = false,
    expectedUserId,
    timeoutMs,
    onHttpResponse,
    onTransportError,
    ...fetchOptions
  } = opcoes;
  const notificar = async (callback, dados) => {
    if (typeof callback !== 'function') return;
    try {
      await callback(dados);
    } catch (error) {
      console.error('Não foi possível registrar diagnóstico HTTP:', {
        nome: error?.name || 'Error',
        codigo: error?.code || null,
      });
    }
  };
  const requisitar = async (token) => {
    let timeoutId;
    try {
      const controller = Number.isFinite(timeoutMs) && timeoutMs > 0 &&
        typeof AbortController !== 'undefined'
        ? new AbortController()
        : null;
      if (controller) timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      const opcoesRequisicao = controller
        ? { ...fetchOptions, signal: fetchOptions.signal || controller.signal }
        : fetchOptions;
      const resposta = await fetchComToken(caminho, opcoesRequisicao, token);
      await notificar(onHttpResponse, {
        statusHttp: resposta.status,
        metodo: fetchOptions.method || 'GET',
        rota: caminho.split('?')[0],
      });
      return resposta;
    } catch (error) {
      await notificar(onTransportError, {
        nome: error?.name || 'Error',
        codigo: typeof error?.code === 'string' ? error.code : null,
        metodo: fetchOptions.method || 'GET',
        rota: caminho.split('?')[0],
      });
      throw error;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  };
  const versaoRequisicao = versaoSessao;
  const token = await carregarToken();
  if (versaoSessao !== versaoRequisicao) {
    const erro = new Error('A sessão mudou antes do envio da requisição.');
    erro.status = expectedUserId ? 403 : 409;
    erro.codigo = expectedUserId ? 'USUARIO_DIVERGENTE' : 'SESSAO_ALTERADA';
    throw erro;
  }
  if (expectedUserId && String(decodificarToken(token)?.sub || '') !== String(expectedUserId)) {
    const erro = new Error('A operação pertence a outra sessão.');
    erro.status = 403;
    erro.codigo = 'USUARIO_DIVERGENTE';
    throw erro;
  }
  const resposta = await requisitar(token);
  if (resposta.status !== 401 || !token || naoRenovarSessao || logoutEmAndamento) {
    return resposta;
  }
  if (versaoSessao !== versaoRequisicao) return resposta;

  const tokenAtualizado = await carregarToken();
  if (versaoSessao !== versaoRequisicao) return resposta;
  if (tokenAtualizado && tokenAtualizado !== token) {
    if (expectedUserId && String(decodificarToken(tokenAtualizado)?.sub || '') !== String(expectedUserId)) {
      return resposta;
    }
    return requisitar(tokenAtualizado);
  }

  const refreshToken = await carregarRefreshToken();
  if (!refreshToken) return resposta;

  if (versaoSessao !== versaoRequisicao) return resposta;
  const renovacao = await renovarComRefreshToken(refreshToken, versaoRequisicao);
  if (renovacao.status !== 'success') return resposta;
  if (versaoSessao !== versaoRequisicao) return resposta;
  if (expectedUserId && String(decodificarToken(renovacao.token)?.sub || '') !== String(expectedUserId)) {
    return resposta;
  }
  return requisitar(renovacao.token);
}


export async function apiJson(caminho, opcoes = {}) {
  let resposta;
  try {
    resposta = await apiFetch(caminho, opcoes);
  } catch (causa) {
    if (Number.isInteger(causa?.status)) throw causa;
    const erro = new Error('Sem conexão com o servidor. Verifique a internet e tente de novo.');
    erro.status = null;
    erro.codigo = causa?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR';
    erro.nomeCausaTecnica = /^[A-Za-z0-9_.-]{1,48}$/.test(String(causa?.name || ''))
      ? causa.name
      : 'Error';
    throw erro;
  }
  let json;
  try {
    json = await resposta.json();
  } catch {
    json = {};
  }
  if (!resposta.ok || json.sucesso === false) {
    const erro = new Error(json.erro || json.error || json.mensagem || `Erro ${resposta.status} no servidor.`);
    erro.status = resposta.status;
    erro.codigo = json.codigo || json.code || null;
    throw erro;
  }
  return json;
}


export function decodificarToken(token) {
  if (!token) return null;
  try {
    const parte = token.split('.')[1];
    if (!parte) return null;
    const b64 = parte.replace(/-/g, '+').replace(/_/g, '/');
    const str = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('utf-8');
    return JSON.parse(str);
  } catch {
    return null;
  }
}

export async function restaurarSessaoPersistida() {
  const token = await carregarToken();
  const claims = decodificarToken(token);
  const roleLocal = Number(claims?.perfil ?? claims?.role);
  const usuarioOffline = claims?.sub && [1, 2, 3, 4].includes(roleLocal) &&
    Number(claims.exp) > Math.floor(Date.now() / 1000)
    ? {
        id: String(claims.sub),
        nome: claims.nome || '',
        role: roleLocal,
      }
    : null;

  let configurada;
  try {
    configurada = await biometriaConfigurada();
  } catch {
    return { status: 'reauth-required' };
  }
  if (!configurada) return token ? { status: 'reauth-required' } : { status: 'missing' };

  let autenticacao;
  try {
    autenticacao = await recuperarSessaoBiometrica();
  } catch {
    return { status: 'reauth-required' };
  }
  if (autenticacao.status === 'invalid') return { status: 'invalid' };
  if (autenticacao.status === 'success') {
    const usuario = autenticacao.data?.usuario;
    const role = Number(usuario?.role);
    if (!usuario?.id || ![1, 2, 3, 4].includes(role)) {
      return { status: 'unavailable' };
    }
    return {
      status: 'success',
      usuario: {
        ...usuario,
        id: String(usuario.id),
        role,
      },
    };
  }
  if (autenticacao.biometriaAutenticada && usuarioOffline) {
    return { status: 'offline', usuario: usuarioOffline };
  }
  return { status: 'reauth-required' };
}


export async function obterUsuarioLogado() {
  const token = await carregarToken();
  return decodificarToken(token);
}
