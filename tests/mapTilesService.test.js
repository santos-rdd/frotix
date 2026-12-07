import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEAFLET_CSS_FALLBACK_URL,
  LEAFLET_CSS_URL,
  LEAFLET_JS_FALLBACK_URL,
  LEAFLET_JS_URL,
  LEAFLET_RESOURCES_HTML,
  MAP_WEBVIEW_USER_AGENT,
  OSM_TILE_ATTRIBUTION,
  OSM_TILE_LAYER_URL,
  SCRIPT_CONFIGURAR_CAMADA_TILES,
} from '../src/services/mapTilesService.js';

function criarMonitorTiles() {
  const ouvintes = new Map();
  const mensagens = [];
  const temporizadores = [];
  const configuracao = {};
  const mapa = {};
  let redesenhos = 0;
  const camada = {
    on(evento, callback) {
      ouvintes.set(evento, callback);
      return this;
    },
    addTo(alvo) {
      alvo.camadaTiles = this;
      return this;
    },
    redraw() {
      redesenhos += 1;
    },
  };
  const L = {
    tileLayer(url, opcoes) {
      configuracao.url = url;
      configuracao.opcoes = opcoes;
      return camada;
    },
  };
  const agendar = (callback, atraso) => temporizadores.push({ callback, atraso });

  new Function('L', 'mapa', 'reportar', 'setTimeout', SCRIPT_CONFIGURAR_CAMADA_TILES)(
    L,
    mapa,
    (status) => mensagens.push(status),
    agendar
  );

  return {
    configuracao,
    mensagens,
    temporizadores,
    mapa,
    disparar: (evento, detalhe) => ouvintes.get(evento)?.(detalhe),
    obterRedesenhos: () => redesenhos,
  };
}

test('tiles usam endpoint oficial, atribuição e níveis de zoom suportados', () => {
  const monitor = criarMonitorTiles();
  assert.equal(monitor.configuracao.url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  assert.equal(monitor.configuracao.opcoes.maxZoom, 19);
  assert.equal(monitor.configuracao.opcoes.attribution, OSM_TILE_ATTRIBUTION);
  assert.equal(monitor.mapa.camadaTiles !== undefined, true);
  assert.equal(OSM_TILE_LAYER_URL, monitor.configuracao.url);
  assert.match(OSM_TILE_ATTRIBUTION, /OpenStreetMap contributors/);
  assert.match(MAP_WEBVIEW_USER_AGENT, /^Frotix\/1\.0\.0 /);

  for (const [zoom, x, y] of [[0, 0, 0], [10, 379, 580], [19, 262143, 262143]]) {
    const url = OSM_TILE_LAYER_URL
      .replace('{z}', String(zoom))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
    assert.match(url, new RegExp(`/${zoom}/${x}/${y}\\.png$`));
  }
});

test('Leaflet tenta CDN alternativo se os recursos primários falharem', () => {
  assert.equal(LEAFLET_RESOURCES_HTML.includes(LEAFLET_CSS_URL), true);
  assert.equal(LEAFLET_RESOURCES_HTML.includes(LEAFLET_JS_URL), true);
  assert.equal(LEAFLET_RESOURCES_HTML.includes(LEAFLET_CSS_FALLBACK_URL), true);
  assert.equal(LEAFLET_RESOURCES_HTML.includes(LEAFLET_JS_FALLBACK_URL), true);
  assert.equal(LEAFLET_RESOURCES_HTML.includes('leaflet_indisponivel'), true);
});

test('falha temporária de tile tenta novamente uma vez e recupera quando carrega', () => {
  const monitor = criarMonitorTiles();
  monitor.disparar('loading');
  monitor.disparar('tileerror');
  monitor.disparar('load');

  assert.deepEqual(monitor.mensagens, []);
  assert.equal(monitor.temporizadores.length, 1);
  assert.equal(monitor.temporizadores[0].atraso, 3000);
  monitor.temporizadores[0].callback();
  assert.equal(monitor.obterRedesenhos(), 1);

  monitor.disparar('loading');
  monitor.disparar('tileload');
  monitor.disparar('load');
  assert.deepEqual(monitor.mensagens, ['tiles_disponiveis']);
});

test('resposta HTTP inválida dos tiles é informada após uma repetição limitada', () => {
  const monitor = criarMonitorTiles();
  monitor.disparar('loading');
  monitor.disparar('tileerror', { error: new Error('HTTP 503') });
  monitor.disparar('load');
  assert.deepEqual(monitor.mensagens, []);

  monitor.temporizadores[0].callback();
  monitor.disparar('loading');
  monitor.disparar('tileerror', { error: new Error('HTTP 503') });
  monitor.disparar('load');
  assert.deepEqual(monitor.mensagens, ['tiles_indisponiveis']);
  assert.equal(monitor.temporizadores.length, 1);
});

test('falha persistente é comunicada e uma carga posterior recupera o mapa', () => {
  const monitor = criarMonitorTiles();
  monitor.disparar('loading');
  monitor.disparar('tileerror');
  monitor.disparar('load');
  monitor.temporizadores[0].callback();
  monitor.disparar('loading');
  monitor.disparar('tileerror');
  monitor.disparar('load');
  assert.deepEqual(monitor.mensagens, ['tiles_indisponiveis']);

  monitor.disparar('loading');
  monitor.disparar('tileload');
  monitor.disparar('load');
  assert.deepEqual(monitor.mensagens, ['tiles_indisponiveis', 'tiles_disponiveis']);
});
