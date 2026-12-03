import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executarMigracoes } from '../src/database/migrations/index.js';
import {
  listarPosicoesGpsPendentes,
  salvarPosicaoGpsPendente,
} from '../src/database/repositories/posicoesGpsRepository.js';
import { definirInstanciaBanco } from '../src/database/index.js';
import { salvarDadoLocal } from '../src/database/repositories/dadosLocaisRepository.js';
import { concluirViagemOffline } from '../src/services/localDataService.js';
import { definirSecureStore, salvarToken } from '../src/services/api.js';
import { sincronizarOperacoes } from '../src/services/syncService.js';
import {
  definirModuloNetInfo,
  definirModuloLocation,
  iniciarMonitorSincronizacaoGps,
  iniciarRastreamentoGps,
} from '../src/services/rastreamentoGpsService.js';

const USUARIO = 'a2000000-0000-0000-0000-000000000001';
const VIAGEM = 'b2000000-0000-0000-0000-000000000001';

class BancoSQLiteTeste {
  constructor() {
    this.db = new DatabaseSync(':memory:');
  }

  async execAsync(sql) {
    this.db.exec(sql);
  }

  async runAsync(sql, parametros = []) {
    return this.db.prepare(sql).run(...parametros);
  }

  async getAllAsync(sql, parametros = []) {
    return this.db.prepare(sql).all(...parametros);
  }

  async getFirstAsync(sql, parametros = []) {
    return this.db.prepare(sql).get(...parametros) || null;
  }

  async withExclusiveTransactionAsync(callback) {
    return callback(this);
  }

  close() {
    this.db.close();
  }
}

async function criarBanco() {
  const db = new BancoSQLiteTeste();
  await executarMigracoes(db);
  definirInstanciaBanco(db);
  return db;
}

async function autenticarMotorista() {
  const armazenamento = {
    itens: new Map(),
    async setItemAsync(chave, valor) { this.itens.set(chave, valor); },
    async getItemAsync(chave) { return this.itens.get(chave) || null; },
    async deleteItemAsync(chave) { this.itens.delete(chave); },
  };
  definirSecureStore(armazenamento);
  const payload = Buffer.from(JSON.stringify({ sub: USUARIO, perfil: 4 })).toString('base64url');
  await salvarToken(`header.${payload}.signature`);
}

test('migration 006 recria a tabela GPS ausente sem apagar dados locais existentes', async () => {
  const db = new BancoSQLiteTeste();
  await db.execAsync(`
    CREATE TABLE schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      versao INTEGER NOT NULL UNIQUE,
      nome TEXT NOT NULL,
      aplicada_em TEXT NOT NULL
    );
    CREATE TABLE dados_existentes (id TEXT PRIMARY KEY, valor TEXT NOT NULL);
    INSERT INTO dados_existentes (id, valor) VALUES ('preservado', 'nao apagar');
  `);
  for (let versao = 1; versao <= 5; versao++) {
    await db.runAsync(
      'INSERT INTO schema_migrations (versao, nome, aplicada_em) VALUES (?, ?, ?)',
      [versao, `migration_${versao}`, new Date().toISOString()]
    );
  }

  try {
    await executarMigracoes(db);

    const tabela = await db.getFirstAsync(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'posicoes_gps_pendentes'"
    );
    const indice = await db.getFirstAsync(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_posicoes_gps_usuario_viagem_data'"
    );
    const dado = await db.getFirstAsync(
      'SELECT valor FROM dados_existentes WHERE id = ?',
      ['preservado']
    );
    const versao = await db.getFirstAsync(
      'SELECT versao FROM schema_migrations WHERE versao = ?',
      [6]
    );

    assert.ok(tabela);
    assert.ok(indice);
    assert.equal(dado.valor, 'nao apagar');
    assert.equal(versao.versao, 6);
  } finally {
    db.close();
  }
});

function resposta(dados, status = 200) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('SQLite deduplica amostras e isola posições por usuário e viagem', async () => {
  const db = await criarBanco();
  const registradaEm = new Date(Date.now() - 60_000).toISOString();
  const primeira = {
    id: 'c2000000-0000-0000-0000-000000000001',
    usuarioId: USUARIO,
    viagemId: VIAGEM,
    latitude: -23.5,
    longitude: -46.5,
    precisao: 5,
    velocidade: null,
    registradaEm,
    criadoEm: new Date().toISOString(),
  };

  try {
    assert.equal((await salvarPosicaoGpsPendente(db, primeira)).changes, 1);
    assert.equal((await salvarPosicaoGpsPendente(db, { ...primeira, id: 'c2000000-0000-0000-0000-000000000002' })).changes, 0);
    assert.equal((await listarPosicoesGpsPendentes(db, USUARIO, VIAGEM)).length, 1);
    assert.equal((await salvarPosicaoGpsPendente(db, {
      ...primeira,
      id: 'c2000000-0000-0000-0000-000000000003',
      usuarioId: 'a2000000-0000-0000-0000-000000000002',
    })).changes, 1);
    assert.equal((await listarPosicoesGpsPendentes(db, USUARIO, VIAGEM)).length, 1);
  } finally {
    definirInstanciaBanco(null);
    db.close();
  }
});

test('GPS usa somente permissão foreground e persiste amostras da viagem autenticada', async () => {
  const db = await criarBanco();
  await autenticarMotorista();
  let observador;
  let opcoes;
  let removido = false;
  definirModuloLocation({
    Accuracy: { Balanced: 3 },
    async requestForegroundPermissionsAsync() {
      return { status: 'granted' };
    },
    async watchPositionAsync(parametros, callback) {
      opcoes = parametros;
      observador = callback;
      return { remove() { removido = true; } };
    },
  });

  let parar;
  try {
    parar = await iniciarRastreamentoGps({ usuarioId: USUARIO, viagemId: VIAGEM });
    assert.equal(opcoes.timeInterval, 15_000);
    assert.equal(opcoes.distanceInterval, 50);
    await observador({
      timestamp: Date.now(),
      coords: { latitude: -23.5, longitude: -46.5, accuracy: 5, speed: 2 },
    });
    assert.equal((await listarPosicoesGpsPendentes(db, USUARIO, VIAGEM)).length, 1);
  } finally {
    parar?.();
    definirModuloLocation(null);
    definirInstanciaBanco(null);
    db.close();
  }
  assert.equal(removido, true);
});

test('conclusão offline preserva a fila GPS até confirmação por posição na sincronização', async (contexto) => {
  const db = await criarBanco();
  await autenticarMotorista();
  const originalFetch = globalThis.fetch;
  contexto.after(() => {
    globalThis.fetch = originalFetch;
    definirInstanciaBanco(null);
    db.close();
  });

  const instante = new Date(Date.now() - 60_000).toISOString();
  const posicoes = [
    {
      id: 'c2000000-0000-0000-0000-000000000011',
      usuarioId: USUARIO,
      viagemId: VIAGEM,
      latitude: -23.5,
      longitude: -46.5,
      precisao: 5,
      velocidade: 2,
      registradaEm: instante,
      criadoEm: new Date().toISOString(),
    },
    {
      id: 'c2000000-0000-0000-0000-000000000012',
      usuarioId: USUARIO,
      viagemId: VIAGEM,
      latitude: -23.51,
      longitude: -46.51,
      precisao: 6,
      velocidade: 3,
      registradaEm: new Date(Date.now() - 30_000).toISOString(),
      criadoEm: new Date().toISOString(),
    },
  ];
  for (const posicao of posicoes) await salvarPosicaoGpsPendente(db, posicao);
  await salvarDadoLocal(db, USUARIO, 'colecao_rotas', [{
    id: VIAGEM,
    status: 'em_transito',
    hodometroInicial: 1000,
    veiculoId: 'veiculo-remoto',
  }]);

  await assert.rejects(
    concluirViagemOffline(USUARIO, VIAGEM, { hodometroFinal: 4101 }),
    /Confirme se o hodômetro final foi digitado corretamente/
  );
  await concluirViagemOffline(USUARIO, VIAGEM, {
    hodometroFinal: 4101,
    confirmarDistanciaElevada: true,
  });
  assert.equal((await listarPosicoesGpsPendentes(db, USUARIO, VIAGEM)).length, 2);

  let respostaGps = 'rede';
  let chamadasConclusao = 0;
  let confirmarDistanciaRecebida = false;
  let idsPersistidas = [];
  globalThis.fetch = async (url, opcoes = {}) => {
    const caminho = new URL(url).pathname;
    if (caminho === '/') return resposta({ sucesso: true });
    if (caminho.endsWith('/posicoes')) {
      const solicitacao = JSON.parse(opcoes.body);
      if (respostaGps === 'rede') throw new TypeError('fetch failed');
      if (respostaGps === 'parcial') {
        idsPersistidas = [solicitacao.posicoes[0].id];
        return resposta({
          sucesso: false,
          persistidas: idsPersistidas,
          naoPersistidas: [solicitacao.posicoes[1].id],
        }, 207);
      }
      idsPersistidas = solicitacao.posicoes.map((item) => item.id);
      return resposta({ sucesso: true, persistidas: idsPersistidas });
    }
    if (caminho.endsWith('/concluir')) {
      chamadasConclusao++;
      confirmarDistanciaRecebida = JSON.parse(opcoes.body).confirmarDistanciaElevada;
      return resposta({ sucesso: true });
    }
    throw new Error(`Chamada inesperada no teste: ${caminho}`);
  };

  const falhaRede = await sincronizarOperacoes(USUARIO);
  assert.equal(falhaRede.sucesso, false);
  assert.equal((await listarPosicoesGpsPendentes(db, USUARIO, VIAGEM)).length, 2);
  assert.equal(chamadasConclusao, 0);

  respostaGps = 'parcial';
  const persistenciaParcial = await sincronizarOperacoes(USUARIO);
  assert.equal(persistenciaParcial.sucesso, false);
  assert.equal((await listarPosicoesGpsPendentes(db, USUARIO, VIAGEM)).length, 1);
  assert.equal(chamadasConclusao, 0);

  respostaGps = 'completa';
  const sincronizada = await sincronizarOperacoes(USUARIO);
  assert.equal(sincronizada.sucesso, true);
  assert.equal((await listarPosicoesGpsPendentes(db, USUARIO, VIAGEM)).length, 0);
  assert.equal(chamadasConclusao, 1);
  assert.equal(confirmarDistanciaRecebida, true);
  assert.deepEqual(idsPersistidas, [posicoes[1].id]);
  assert.equal((await db.getAllAsync('SELECT * FROM sync_queue WHERE usuario_id = ?', [USUARIO])).length, 0);
});

test('fila GPS pendente sincroniza após reconexão sem depender de nova amostra', async (contexto) => {
  const db = await criarBanco();
  await autenticarMotorista();
  const fetchOriginal = globalThis.fetch;
  contexto.after(() => {
    globalThis.fetch = fetchOriginal;
    definirModuloNetInfo(null);
    definirInstanciaBanco(null);
    db.close();
  });

  const posicao = {
    id: 'c2000000-0000-0000-0000-000000000021',
    usuarioId: USUARIO,
    viagemId: VIAGEM,
    latitude: -23.5,
    longitude: -46.5,
    precisao: 5,
    velocidade: 2,
    registradaEm: new Date().toISOString(),
    criadoEm: new Date().toISOString(),
  };
  await salvarPosicaoGpsPendente(db, posicao);

  let notificarConexao;
  let requisições = 0;
  let cabecalhoAutorizacao;
  globalThis.fetch = async (url, opcoes = {}) => {
    const caminho = new URL(url).pathname;
    if (caminho === '/') return resposta({ sucesso: true });
    if (caminho.endsWith('/posicoes')) {
      requisições++;
      cabecalhoAutorizacao = opcoes.headers?.Authorization;
      const corpo = JSON.parse(opcoes.body);
      assert.equal(corpo.posicoes[0].id, posicao.id);
      assert.equal(corpo.posicoes[0].registradaEm, posicao.registradaEm);
      return resposta({ sucesso: true, persistidas: [posicao.id], naoPersistidas: [] });
    }
    throw new Error(`Chamada inesperada no teste: ${caminho}`);
  };
  definirModuloNetInfo({
    addEventListener(callback) {
      notificarConexao = callback;
      return () => {};
    },
  });

  const parar = iniciarMonitorSincronizacaoGps(USUARIO);
  try {
    await new Promise((resolve) => setTimeout(resolve, 0));
    notificarConexao({ isConnected: false, isInternetReachable: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(requisições, 0);

    notificarConexao({ isConnected: true, isInternetReachable: true });
    for (let tentativa = 0; tentativa < 40; tentativa++) {
      if ((await listarPosicoesGpsPendentes(db, USUARIO, VIAGEM)).length === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    assert.equal(requisições, 1);
    assert.match(cabecalhoAutorizacao, /^Bearer /);
    assert.equal((await listarPosicoesGpsPendentes(db, USUARIO, VIAGEM)).length, 0);
  } finally {
    parar();
  }
});
