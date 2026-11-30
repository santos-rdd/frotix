import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularGeometriaDaPosicao,
  calcularGeometriaRodoviaria,
  limparCacheRoteamento,
} from '../src/services/roteamentoService.js';
import {
  criarControladorRota,
  PARAMETROS_RECALCULO_ROTA,
} from '../src/services/routeProgressService.js';

function criarRelogio(inicio = 1_700_000_000_000) {
  let instante = inicio;
  const timers = new Set();

  const agendar = (callback, atraso) => {
    const timer = { callback, executarEm: instante + atraso, cancelado: false };
    timers.add(timer);
    return timer;
  };
  const cancelar = (timer) => {
    timer.cancelado = true;
    timers.delete(timer);
  };
  const proximoTimer = () => [...timers]
    .filter((timer) => !timer.cancelado)
    .sort((a, b) => a.executarEm - b.executarEm)[0];

  return {
    agora: () => instante,
    quantidadeTimers: () => timers.size,
    async avancar(duracao) {
      const limite = instante + duracao;
      while (true) {
        const timer = proximoTimer();
        if (!timer || timer.executarEm > limite) break;
        timers.delete(timer);
        instante = timer.executarEm;
        await timer.callback();
      }
      instante = limite;
    },
    executarProximo() {
      const timer = proximoTimer();
      if (!timer) return Promise.resolve();
      timers.delete(timer);
      instante = timer.executarEm;
      return timer.callback();
    },
    agendar,
    cancelar,
  };
}

function criarPosicao(relogio, latitude, longitude, campos = {}) {
  return {
    latitude,
    longitude,
    precisao: 8,
    registradaEm: relogio.agora(),
    ...campos,
  };
}

function criarCalculadorDeTeste(chamadas, resultado = ({ latitude, longitude }) => ({
  sucesso: true,
  coordenadas: [[latitude, longitude], [0, 0.02]],
})) {
  return async (posicao, destino) => {
    chamadas.push({ posicao, destino });
    return resultado(posicao, destino);
  };
}

function criarRastreador(relogio, calcularRota, aoAtualizarRota = () => {}, aoFalhar = () => {}) {
  return criarControladorRota({
    calcularRota,
    aoAtualizarRota,
    aoFalhar,
    agora: relogio.agora,
    agendar: relogio.agendar,
    cancelarAgendamento: relogio.cancelar,
  });
}

test('geometria rodoviária usa a rota OSRM e converte pontos para latitude/longitude', async (contexto) => {
  const fetchOriginal = globalThis.fetch;
  contexto.after(() => {
    globalThis.fetch = fetchOriginal;
    limparCacheRoteamento();
  });
  limparCacheRoteamento();

  let urlSolicitada;
  globalThis.fetch = async (url) => {
    urlSolicitada = String(url);
    return new Response(JSON.stringify({
      code: 'Ok',
      routes: [{
        geometry: {
          type: 'LineString',
          coordinates: [
            [-47.0608, -22.9056],
            [-46.3333, -23.9608],
          ],
        },
      }],
    }), { status: 200 });
  };

  const resultado = await calcularGeometriaRodoviaria('Campinas', 'Santos');

  assert.equal(resultado.sucesso, true);
  assert.match(urlSolicitada, /overview=full/);
  assert.match(urlSolicitada, /geometries=geojson/);
  assert.deepEqual(resultado.coordenadas, [
    [-22.9056, -47.0608],
    [-23.9608, -46.3333],
  ]);
});

test('geometrias completas de viagens diferentes mantêm suas origens e destinos', async (contexto) => {
  const fetchOriginal = globalThis.fetch;
  contexto.after(() => {
    globalThis.fetch = fetchOriginal;
    limparCacheRoteamento();
  });
  limparCacheRoteamento();

  globalThis.fetch = async (url) => {
    const rota = String(url).includes('-47.0608,-22.9056')
      ? [[-47.0608, -22.9056], [-46.3333, -23.9608]]
      : [[-46.6333, -23.5505], [-43.1729, -22.9068]];
    return new Response(JSON.stringify({
      code: 'Ok',
      routes: [{ geometry: { type: 'LineString', coordinates: rota } }],
    }), { status: 200 });
  };

  const [campinasSantos, saoPauloRio] = await Promise.all([
    calcularGeometriaRodoviaria('Campinas', 'Santos'),
    calcularGeometriaRodoviaria('São Paulo', 'Rio de Janeiro'),
  ]);

  assert.deepEqual(campinasSantos.coordenadas, [
    [-22.9056, -47.0608],
    [-23.9608, -46.3333],
  ]);
  assert.deepEqual(saoPauloRio.coordenadas, [
    [-23.5505, -46.6333],
    [-22.9068, -43.1729],
  ]);
});

test('geometria não substitui rota indisponível por uma linha reta', async (contexto) => {
  const fetchOriginal = globalThis.fetch;
  contexto.after(() => {
    globalThis.fetch = fetchOriginal;
    limparCacheRoteamento();
  });
  limparCacheRoteamento();

  globalThis.fetch = async () => new Response(JSON.stringify({
    code: 'NoRoute',
    routes: [],
  }), { status: 200 });

  const resultado = await calcularGeometriaRodoviaria('Campinas', 'Santos');

  assert.equal(resultado.sucesso, false);
  assert.deepEqual(resultado.coordenadas, []);
});

test('geometria dinâmica envia a coordenada GPS exata como origem e mantém o destino', async (contexto) => {
  const fetchOriginal = globalThis.fetch;
  contexto.after(() => {
    globalThis.fetch = fetchOriginal;
    limparCacheRoteamento();
  });
  limparCacheRoteamento();

  let urlSolicitada;
  globalThis.fetch = async (url) => {
    urlSolicitada = String(url);
    return new Response(JSON.stringify({
      code: 'Ok',
      routes: [{
        geometry: {
          type: 'LineString',
          coordinates: [[-46.5, -23.5], [-46.3333, -23.9608]],
        },
      }],
    }), { status: 200 });
  };

  const resultado = await calcularGeometriaDaPosicao(
    { latitude: -23.5, longitude: -46.5 },
    'Santos'
  );

  assert.equal(resultado.sucesso, true);
  assert.match(urlSolicitada, /-46\.5,-23\.5;-46\.3333,-23\.9608/);
});

test('geometria dinâmica rejeita coordenadas GPS nulas em vez de convertê-las em zero', async (contexto) => {
  const fetchOriginal = globalThis.fetch;
  contexto.after(() => {
    globalThis.fetch = fetchOriginal;
    limparCacheRoteamento();
  });
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    return new Response('[]', { status: 200 });
  };

  const resultado = await calcularGeometriaDaPosicao(
    { latitude: null, longitude: null },
    'Santos'
  );

  assert.equal(resultado.sucesso, false);
  assert.deepEqual(resultado.coordenadas, []);
  assert.equal(chamadas, 0);
});

test('geometria dinâmica não solicita OSRM sem coordenadas válidas do destino', async (contexto) => {
  const fetchOriginal = globalThis.fetch;
  contexto.after(() => {
    globalThis.fetch = fetchOriginal;
    limparCacheRoteamento();
  });
  limparCacheRoteamento();
  const chamadas = [];
  globalThis.fetch = async (url) => {
    chamadas.push(String(url));
    return new Response(JSON.stringify([{ lat: 'NaN', lon: '-46.5' }]), { status: 200 });
  };

  const resultado = await calcularGeometriaDaPosicao(
    { latitude: -23.5, longitude: -46.5 },
    'Local sem coordenadas de teste'
  );

  assert.equal(resultado.sucesso, false);
  assert.deepEqual(resultado.coordenadas, []);
  assert.match(resultado.erro, /localizar o destino/);
  assert.equal(chamadas.length, 1);
  assert.match(chamadas[0], /nominatim\.openstreetmap\.org/);
});

test('controlador publica a geometria OSRM recebida para desenhar o trajeto', async (contexto) => {
  const fetchOriginal = globalThis.fetch;
  contexto.after(() => {
    globalThis.fetch = fetchOriginal;
    limparCacheRoteamento();
  });
  limparCacheRoteamento();

  let urlSolicitada;
  globalThis.fetch = async (url) => {
    urlSolicitada = String(url);
    return new Response(JSON.stringify({
      code: 'Ok',
      routes: [{
        geometry: {
          type: 'LineString',
          coordinates: [[-46.63, -23.55], [-46.3333, -23.9608]],
        },
      }],
    }), { status: 200 });
  };

  const relogio = criarRelogio();
  const rotasPublicadas = [];
  const rastreador = criarRastreador(
    relogio,
    calcularGeometriaDaPosicao,
    (rota) => { if (rota) rotasPublicadas.push(rota); }
  );
  rastreador.atualizar(criarPosicao(relogio, -23.55, -46.63), 'Santos');
  await relogio.avancar(0);

  assert.match(urlSolicitada, /-46\.63,-23\.55;-46\.3333,-23\.9608/);
  assert.deepEqual(rotasPublicadas[0].coordenadas, [
    [-23.55, -46.63],
    [-23.9608, -46.3333],
  ]);
  rastreador.encerrar();
});

test('rota inicial parte da posição GPS atual, usando o destino final da viagem', async () => {
  const relogio = criarRelogio();
  const chamadas = [];
  const rastreador = criarRastreador(relogio, criarCalculadorDeTeste(chamadas));

  rastreador.atualizar(criarPosicao(relogio, -23.5, -46.5), 'Santos');
  await relogio.avancar(0);

  assert.equal(chamadas.length, 1);
  assert.deepEqual(chamadas[0].posicao, {
    latitude: -23.5,
    longitude: -46.5,
    timestamp: relogio.agora(),
    precisao: 8,
  });
  assert.equal(chamadas[0].destino, 'Santos');
  rastreador.encerrar();
});

test('rota restante é recalculada após avanço suficiente e usa a posição mais recente do monitor', async () => {
  const relogio = criarRelogio();
  const chamadas = [];
  const rastreador = criarRastreador(relogio, criarCalculadorDeTeste(chamadas));
  rastreador.atualizar(criarPosicao(relogio, 0, 0), 'Destino final');
  await relogio.avancar(0);

  await relogio.avancar(31_000);
  const posicaoMaisRecente = {
    latitude: 0,
    longitude: 0.0055,
    precisao_m: 12,
    registrada_em: relogio.agora(),
  };
  rastreador.atualizar(posicaoMaisRecente, 'Destino final');
  await relogio.avancar(PARAMETROS_RECALCULO_ROTA.debounceMs);

  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[1].posicao.longitude, posicaoMaisRecente.longitude);
  assert.equal(chamadas[1].destino, 'Destino final');
  rastreador.encerrar();
});

test('duas posições consecutivas fora da rota provocam recálculo por desvio', async () => {
  const relogio = criarRelogio();
  const chamadas = [];
  const rastreador = criarRastreador(relogio, criarCalculadorDeTeste(chamadas));
  rastreador.atualizar(criarPosicao(relogio, 0, 0), 'Destino final');
  await relogio.avancar(0);

  await relogio.avancar(15_000);
  const primeiroDesvio = criarPosicao(relogio, 0.002, 0.001);
  assert.equal(rastreador.atualizar(primeiroDesvio, 'Destino final').motivo, null);
  assert.equal(relogio.quantidadeTimers(), 0);

  await relogio.avancar(15_000);
  const segundoDesvio = criarPosicao(relogio, 0.002, 0.0015);
  assert.equal(rastreador.atualizar(segundoDesvio, 'Destino final').motivo, 'desvio');
  await relogio.avancar(PARAMETROS_RECALCULO_ROTA.debounceMs);

  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[1].posicao.latitude, segundoDesvio.latitude);
  assert.equal(chamadas[1].posicao.longitude, segundoDesvio.longitude);
  rastreador.encerrar();
});

test('progresso usa debounce e intervalo mínimo em vez de pedir rota em cada posição', async () => {
  const relogio = criarRelogio();
  const chamadas = [];
  const rastreador = criarRastreador(relogio, criarCalculadorDeTeste(chamadas));
  rastreador.atualizar(criarPosicao(relogio, 0, 0), 'Destino final');
  await relogio.avancar(0);

  await relogio.avancar(10_000);
  rastreador.atualizar(criarPosicao(relogio, 0, 0.006), 'Destino final');
  for (let passo = 1; passo <= 10; passo += 1) {
    await relogio.avancar(1_000);
    rastreador.atualizar(criarPosicao(relogio, 0, 0.006 + passo * 0.00001), 'Destino final');
  }

  assert.equal(chamadas.length, 1);
  assert.equal(relogio.quantidadeTimers(), 1);
  await relogio.avancar(8_999);
  assert.equal(chamadas.length, 1);
  await relogio.avancar(1_001);

  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[1].posicao.longitude, 0.0061);
  rastreador.encerrar();
});

test('atualizações durante uma solicitação não iniciam requisições simultâneas', async () => {
  const relogio = criarRelogio();
  let concluirPrimeira;
  let chamadas = 0;
  let requisicoesAtivas = 0;
  let maximoSimultaneo = 0;
  const rastreador = criarRastreador(relogio, async (posicao) => {
    chamadas += 1;
    requisicoesAtivas += 1;
    maximoSimultaneo = Math.max(maximoSimultaneo, requisicoesAtivas);
    if (chamadas === 1) {
      return new Promise((resolve) => {
        concluirPrimeira = (resultado) => {
          requisicoesAtivas -= 1;
          resolve(resultado);
        };
      });
    }
    requisicoesAtivas -= 1;
    return { sucesso: true, coordenadas: [[posicao.latitude, posicao.longitude], [0, 0.02]] };
  });

  rastreador.atualizar(criarPosicao(relogio, 0, 0), 'Destino final');
  const primeiraRequisicao = relogio.executarProximo();
  await Promise.resolve();
  await Promise.resolve();
  await relogio.avancar(15_000);
  rastreador.atualizar(criarPosicao(relogio, 0, 0.002), 'Destino final');
  assert.equal(chamadas, 1);
  assert.equal(maximoSimultaneo, 1);

  concluirPrimeira({ sucesso: true, coordenadas: [[0, 0], [0, 0.02]] });
  await primeiraRequisicao;
  await relogio.avancar(15_000);

  assert.equal(chamadas, 2);
  assert.equal(maximoSimultaneo, 1);
  rastreador.encerrar();
});

test('falha no recálculo preserva a última geometria válida', async () => {
  const relogio = criarRelogio();
  const rotasPublicadas = [];
  let chamadas = 0;
  const rastreador = criarRastreador(relogio, async (posicao) => {
    chamadas += 1;
    return chamadas === 1
      ? { sucesso: true, coordenadas: [[posicao.latitude, posicao.longitude], [0, 0.02]] }
      : { sucesso: false, erro: 'OSRM indisponível', coordenadas: [] };
  }, (rota) => {
    if (rota) rotasPublicadas.push(rota);
  });
  rastreador.atualizar(criarPosicao(relogio, 0, 0), 'Destino final');
  await relogio.avancar(0);
  const rotaValida = rastreador.obterRota();

  await relogio.avancar(30_000);
  rastreador.atualizar(criarPosicao(relogio, 0, 0.006), 'Destino final');
  await relogio.avancar(PARAMETROS_RECALCULO_ROTA.debounceMs);

  assert.equal(rastreador.obterRota(), rotaValida);
  assert.equal(rotasPublicadas.length, 1);
  assert.equal(chamadas, 2);
  rastreador.encerrar();
});

test('posição ausente, antiga ou imprecisa não inicia nem move a rota', async () => {
  const relogio = criarRelogio();
  const chamadas = [];
  const rastreador = criarRastreador(relogio, criarCalculadorDeTeste(chamadas));

  assert.equal(rastreador.atualizar(null, 'Destino final').aceita, false);
  assert.equal(
    rastreador.atualizar(criarPosicao(relogio, 0, 0, {
      registradaEm: relogio.agora() - PARAMETROS_RECALCULO_ROTA.idadeMaximaPosicaoMs - 1,
    }), 'Destino final').motivo,
    'posicao_antiga'
  );
  assert.equal(
    rastreador.atualizar(criarPosicao(relogio, 0, 0, { precisao: 150 }), 'Destino final').motivo,
    'precisao_insuficiente'
  );
  assert.equal(
    rastreador.atualizar(criarPosicao(relogio, 0, 0, { precisao: null }), 'Destino final').motivo,
    'precisao_insuficiente'
  );
  assert.equal(
    rastreador.atualizar(criarPosicao(relogio, 0, 0, { latitude: null }), 'Destino final').motivo,
    'coordenadas_invalidas'
  );
  assert.equal(relogio.quantidadeTimers(), 0);

  rastreador.encerrar();
  assert.equal(chamadas.length, 0);
});
