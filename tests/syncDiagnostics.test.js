import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listarEventosDiagnostico,
  registrarEventoDiagnostico,
} from '../src/database/repositories/syncDiagnosticsRepository.js';
import { apiJson, definirSecureStore } from '../src/services/api.js';
import {
  gerarCorrelationIdSync,
  hashUsuarioDiagnostico,
  normalizarCodigoDiagnostico,
} from '../shared/syncDiagnostics.js';

function criarBancoDiagnostico() {
  const eventos = [];
  return {
    eventos,
    async runAsync(sql, params) {
      assert.match(sql, /INSERT INTO sync_diagnostics/);
      const [
        correlation_id, id_local, usuario_ref, evento, metodo, rota, status_http,
        codigo_erro, mensagem_tecnica, detalhes, registrada_em,
      ] = params;
      eventos.push({
        correlation_id,
        id_local,
        usuario_ref,
        evento,
        metodo,
        rota,
        status_http,
        codigo_erro,
        mensagem_tecnica,
        detalhes,
        registrada_em,
      });
    },
    async getAllAsync(sql) {
      assert.match(sql, /FROM sync_diagnostics/);
      return [...eventos];
    },
  };
}

test('diagnóstico persistente registra apenas metadados de sincronização', async () => {
  const db = criarBancoDiagnostico();
  await registrarEventoDiagnostico(db, {
    correlationId: 'tx_local_123',
    idLocal: 'tx_local_123',
    usuarioRef: hashUsuarioDiagnostico('usuario-interno'),
    evento: 'http_response',
    metodo: 'POST',
    rota: '/financeiro/transacoes',
    statusHttp: 201,
    codigoErro: null,
    mensagemTecnica: null,
    detalhes: { idRemoto: 'remote-123' },
    registradaEm: '2026-12-08T12:00:00.000Z',
  });

  const eventos = await listarEventosDiagnostico(db);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].id_local, 'tx_local_123');
  assert.equal(eventos[0].usuario_ref, hashUsuarioDiagnostico('usuario-interno'));
  assert.equal(eventos[0].status_http, 201);
  assert.equal(eventos[0].detalhes, '{"idRemoto":"remote-123"}');
  assert.equal(JSON.stringify(eventos).includes('usuario-interno'), false);
});

test('correlação e códigos de diagnóstico são limitados a caracteres seguros', () => {
  assert.equal(gerarCorrelationIdSync('tx_valid_1'), 'tx_valid_1');
  assert.match(gerarCorrelationIdSync('bad\r\nid'), /^sync_\d+_[a-z0-9]+$/);
  assert.equal(normalizarCodigoDiagnostico('USUARIO_DIVERGENTE'), 'USUARIO_DIVERGENTE');
  assert.equal(normalizarCodigoDiagnostico('token\nsecreto'), null);
});

test('apiJson expõe status HTTP e correlação sem gravar payload ou token', async () => {
  const anteriorFetch = global.fetch;
  const respostas = [];
  let opcoesRequisicao;
  definirSecureStore({
    async getItemAsync() { return null; },
    async setItemAsync() {},
    async deleteItemAsync() {},
  });
  global.fetch = async (_url, opcoes) => {
    opcoesRequisicao = opcoes;
    return {
      status: 201,
      ok: true,
      async json() { return { sucesso: true, lancamento: { id: 'remote-1' } }; },
    };
  };

  try {
    const resposta = await apiJson('/financeiro/transacoes', {
      method: 'POST',
      body: { descricao: 'não deve ser registrada no diagnóstico' },
      headers: { 'X-Correlation-ID': 'tx_local_2' },
      onHttpResponse: (evento) => respostas.push(evento),
    });
    assert.equal(resposta.sucesso, true);
    assert.equal(opcoesRequisicao.headers['X-Correlation-ID'], 'tx_local_2');
    assert.equal(opcoesRequisicao.onHttpResponse, undefined);
    assert.deepEqual(respostas, [{
      statusHttp: 201,
      metodo: 'POST',
      rota: '/financeiro/transacoes',
    }]);
  } finally {
    global.fetch = anteriorFetch;
  }
});

test('apiFetch registra causa técnica de transporte sem persistir a mensagem bruta', async () => {
  const anteriorFetch = global.fetch;
  const falhas = [];
  global.fetch = async () => {
    const error = new TypeError('Network request failed');
    error.code = 'EHOSTUNREACH';
    throw error;
  };

  try {
    await assert.rejects(apiJson('/financeiro/transacoes', {
      method: 'POST',
      onTransportError: (evento) => falhas.push(evento),
    }), (error) => error.codigo === 'NETWORK_ERROR' && error.status === null);
    assert.deepEqual(falhas, [{
      nome: 'TypeError',
      codigo: 'EHOSTUNREACH',
      metodo: 'POST',
      rota: '/financeiro/transacoes',
    }]);
    assert.equal(JSON.stringify(falhas).includes('Network request failed'), false);
  } finally {
    global.fetch = anteriorFetch;
  }
});
