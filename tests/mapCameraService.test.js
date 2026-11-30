import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PARAMETROS_CAMERA_RASTREAMENTO,
  SCRIPT_CALCULAR_CENTRO_CAMERA,
  SCRIPT_DECISOR_CAMERA_RASTREAMENTO,
} from '../src/services/mapCameraService.js';

const decidirCameraRastreamento = new Function(
  'PARAMETROS_CAMERA_RASTREAMENTO',
  `${SCRIPT_DECISOR_CAMERA_RASTREAMENTO}; return decidirCameraRastreamento;`
)(PARAMETROS_CAMERA_RASTREAMENTO);

const agora = 1_700_000_000_000;
const posicaoValida = {
  latitude: -23.55,
  longitude: -46.63,
  registradaEm: new Date(agora).toISOString(),
  precisao: 8,
};

test('câmera acompanha a posição GPS confiável com zoom e deslocamento definidos', () => {
  assert.deepEqual(
    decidirCameraRastreamento(
      posicaoValida,
      { acompanhamentoAtivo: true, monitorarTodas: false },
      agora
    ),
    {
      acao: 'acompanhar',
      retomada: false,
      posicao: {
        latitude: -23.55,
        longitude: -46.63,
        horario: agora,
        precisao: 8,
      },
      zoom: 16,
      deslocamentoVerticalRelativo: 0.14,
      distanciaMinimaMovimentoMetros: 20,
      duracaoAnimacaoSegundos: 0.65,
    }
  );
});

test('decisão de câmera serializada permanece executável na página Leaflet', () => {
  const executarNoMapa = new Function(
    'posicao',
    'estado',
    'agora',
    'parametros',
    `const PARAMETROS_CAMERA_RASTREAMENTO = parametros;
     ${SCRIPT_DECISOR_CAMERA_RASTREAMENTO}
     return decidirCameraRastreamento(posicao, estado, agora, PARAMETROS_CAMERA_RASTREAMENTO);`
  );
  assert.equal(
    executarNoMapa(
      posicaoValida,
      { acompanhamentoAtivo: true },
      agora,
      PARAMETROS_CAMERA_RASTREAMENTO
    ).acao,
    'acompanhar'
  );
});

test('câmera centra a nova posição com o marcador abaixo do centro', () => {
  const calcularCentro = new Function(
    `${SCRIPT_CALCULAR_CENTRO_CAMERA}; return calcularCentroCamera;`
  )();
  const criarPonto = (x, y) => ({
    x,
    y,
    subtract(outro) {
      return { x: this.x - outro.x, y: this.y - outro.y };
    },
  });
  let coordenadaProjetada;
  const mapaFalso = {
    project(coordenadas, zoom) {
      coordenadaProjetada = { coordenadas, zoom };
      return {
        x: 120,
        y: 240,
        subtract(outro) {
          return { x: this.x - outro.x, y: this.y - outro.y };
        },
      };
    },
    getSize: () => ({ y: 500 }),
    unproject: (ponto, zoom) => ({ ...ponto, zoom }),
  };
  const centro = calcularCentro(
    mapaFalso,
    {
      acao: 'acompanhar',
      posicao: { latitude: -23.5, longitude: -46.6 },
      zoom: 16,
      deslocamentoVerticalRelativo: 0.14,
    },
    criarPonto
  );

  assert.deepEqual(coordenadaProjetada, {
    coordenadas: [-23.5, -46.6],
    zoom: 16,
  });
  assert.deepEqual(centro, { x: 120, y: 170, zoom: 16 });
});

test('câmera ignora posições antigas, imprecisas ou incompletas', () => {
  assert.equal(decidirCameraRastreamento(
    { ...posicaoValida, registradaEm: new Date(agora - 100_000).toISOString() },
    { acompanhamentoAtivo: true },
    agora
  ).acao, 'ignorar');
  assert.equal(decidirCameraRastreamento(
    { ...posicaoValida, precisao: 101 },
    { acompanhamentoAtivo: true },
    agora
  ).acao, 'ignorar');
  assert.equal(decidirCameraRastreamento(
    { latitude: -23.55, longitude: -46.63 },
    { acompanhamentoAtivo: true },
    agora
  ).acao, 'ignorar');
  assert.equal(decidirCameraRastreamento(
    { ...posicaoValida, latitude: '' },
    { acompanhamentoAtivo: true },
    agora
  ).acao, 'ignorar');
});

test('câmera pausa durante exploração manual e retoma após inatividade', () => {
  const estado = {
    acompanhamentoAtivo: false,
    ultimaInteracaoManualEm: agora,
  };
  assert.deepEqual(
    decidirCameraRastreamento(posicaoValida, estado, agora + 30_000),
    { acao: 'pausada', motivo: 'interacao_manual' }
  );

  const retomada = decidirCameraRastreamento(
    posicaoValida,
    estado,
    agora + PARAMETROS_CAMERA_RASTREAMENTO.pausaManualMs + 1
  );
  assert.equal(retomada.acao, 'acompanhar');
  assert.equal(retomada.retomada, true);
});

test('câmera automática não acompanha individualmente o modo de monitoramento coletivo', () => {
  assert.deepEqual(
    decidirCameraRastreamento(
      posicaoValida,
      { acompanhamentoAtivo: true, monitorarTodas: true },
      agora
    ),
    { acao: 'ignorar', motivo: 'monitoramento_coletivo' }
  );
});
