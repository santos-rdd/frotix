import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PARAMETROS_CAMERA_RASTREAMENTO,
  SCRIPT_CALCULAR_CENTRO_CAMERA,
  SCRIPT_DECISOR_CAMERA_RASTREAMENTO,
  SCRIPT_INTERACAO_MAPA,
  SCRIPT_RECENTRALIZAR_MAPA_GESTAO,
} from '../src/services/mapCameraService.js';
import {
  filtrarRotasAtivas,
  montarMarcadoresRota,
  obterPontosRecentralizacao,
  selecionarPosicoesAtuaisValidas,
} from '../src/services/mapPresentationService.js';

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

test('gestão seleciona somente a posição GPS mais recente ainda válida', () => {
  const posicoes = selecionarPosicoesAtuaisValidas([
    {
      viagemId: 'viagem-1',
      latitude: -25.4,
      longitude: -49.2,
      registrada_em: new Date(agora - 20_000).toISOString(),
      precisao_m: 12,
    },
    {
      viagemId: 'viagem-1',
      latitude: -19.9,
      longitude: -43.9,
      registrada_em: new Date(agora - 5_000).toISOString(),
      precisao_m: 15,
    },
    {
      viagemId: 'viagem-2',
      latitude: -23.5,
      longitude: -46.6,
      registrada_em: new Date(agora - 2_000).toISOString(),
      precisao_m: 101,
    },
  ], agora);

  assert.equal(posicoes.length, 1);
  assert.equal(posicoes[0].viagemId, 'viagem-1');
  assert.equal(posicoes[0].latitude, -19.9);
});

test('origem original permanece referência e destino usa o fim da geometria', () => {
  const rota = {
    id: 'viagem-atual',
    destino: 'Santos - SP',
    coordenadas: [[-19.9, -43.9], [-23.96, -46.33]],
  };
  const origem = {
    id: 'viagem-atual',
    origem: 'Curitiba - PR',
    coordenadas: [-25.4284, -49.2731],
  };

  assert.deepEqual(
    montarMarcadoresRota([rota], [origem]),
    [
      {
        id: 'origem:viagem-atual',
        tipo: 'origem',
        coordenadas: [-25.4284, -49.2731],
        rotulo: 'Origem: Curitiba - PR',
      },
      {
        id: 'destino:viagem-atual',
        tipo: 'destino',
        coordenadas: [-23.96, -46.33],
        rotulo: 'Destino: Santos - SP',
      },
    ]
  );
});

test('motorista mantém um único marcador de chegada no fim da rota recalculada', () => {
  const primeiraRota = {
    id: 'viagem-1',
    destino: 'Santos - SP',
    coordenadas: [[-23.55, -46.63], [-23.96, -46.33]],
  };
  const rotaRecalculada = {
    ...primeiraRota,
    coordenadas: [[-23.5, -46.6], [-23.96, -46.33]],
  };

  const primeiraAtualizacao = montarMarcadoresRota([primeiraRota], [], true);
  const segundaAtualizacao = montarMarcadoresRota([rotaRecalculada], [], true);

  assert.equal(primeiraAtualizacao.length, 1);
  assert.equal(segundaAtualizacao.length, 1);
  assert.equal(segundaAtualizacao[0].tipo, 'destino');
  assert.deepEqual(segundaAtualizacao[0].coordenadas, [-23.96, -46.33]);
});

test('pontos de recentralização usam somente a viagem ativa e dados GPS válidos', () => {
  const pontos = obterPontosRecentralizacao({
    idsAtivos: ['selecionada'],
    rotas: [
      { id: 'selecionada', coordenadas: [[-19.9, -43.9], [-23.96, -46.33]] },
      { id: 'anterior', coordenadas: [[-25.4, -49.2], [-23.5, -46.6]] },
    ],
    origensReferencia: [
      { id: 'selecionada', coordenadas: [-25.4284, -49.2731] },
      { id: 'anterior', coordenadas: [-30.03, -51.21] },
    ],
    posicoes: [
      { viagemId: 'selecionada', latitude: -19.9, longitude: -43.9 },
      { viagemId: 'anterior', latitude: -30.03, longitude: -51.21 },
      { viagemId: 'selecionada', latitude: 91, longitude: 0 },
    ],
  });

  assert.deepEqual(pontos, [
    [-19.9, -43.9],
    [-23.96, -46.33],
    [-25.4284, -49.2731],
  ]);
});

test('trocar a viagem ou motorista descarta rotas e pontos anteriores', () => {
  const viagensSelecionadas = [{
    id: 'viagem-atual',
    motoristaId: 'motorista-atual',
    destino: 'Santos - SP',
    posicao: { latitude: -23.5, longitude: -46.6 },
  }];
  const rotas = filtrarRotasAtivas([
    {
      id: 'viagem-atual',
      motoristaId: 'motorista-anterior',
      coordenadas: [[-25.4, -49.2], [-23.96, -46.33]],
    },
    {
      id: 'viagem-anterior',
      motoristaId: 'motorista-atual',
      coordenadas: [[-30.03, -51.21], [-23.96, -46.33]],
    },
    {
      id: 'viagem-atual',
      motoristaId: 'motorista-atual',
      coordenadas: [[-23.5, -46.6], [-23.96, -46.33]],
    },
  ], viagensSelecionadas);

  assert.equal(rotas.length, 1);
  assert.deepEqual(rotas[0].coordenadas[0], [-23.5, -46.6]);
});

test('recentralização da gestão enquadra os pontos com limite amplo de zoom', () => {
  let enquadramento;
  const mapaFalso = {
    fitBounds: (pontos, opcoes) => { enquadramento = { pontos, opcoes }; },
    setView: () => assert.fail('não deveria aproximar para uma única rua'),
  };
  const recentralizar = new Function(
    'mapa',
    'L',
    'executarMovimentoProgramatico',
    `let usuarioMoveuMapa = true;
     let enquadramentoComPosicaoFeito = false;
     ${SCRIPT_RECENTRALIZAR_MAPA_GESTAO}
     return recentralizarMapaGestao;`
  )(
    mapaFalso,
    { latLngBounds: (pontos) => pontos },
    (acao) => acao()
  );
  const pontos = [[-25.4284, -49.2731], [-19.9, -43.9], [-23.96, -46.33]];

  assert.equal(recentralizar(pontos), true);
  assert.deepEqual(enquadramento, {
    pontos,
    opcoes: { padding: [50, 50], maxZoom: 15 },
  });
});

test('gestos no mapa bloqueiam a rolagem pai até o último ponteiro ser liberado', () => {
  const eventosMapa = {};
  const eventosJanela = {};
  const elementoMapa = {
    addEventListener: (tipo, callback) => { eventosMapa[tipo] = callback; },
  };
  const janela = {
    PointerEvent: function PointerEvent() {},
    addEventListener: (tipo, callback) => { eventosJanela[tipo] = callback; },
  };
  const interacoes = [];
  const conectar = new Function(
    `${SCRIPT_INTERACAO_MAPA}; return conectarInteracaoMapa;`
  )();

  conectar(elementoMapa, janela, (ativa) => interacoes.push(ativa));
  eventosMapa.pointerdown({ pointerId: 1 });
  eventosMapa.pointerdown({ pointerId: 2 });
  eventosJanela.pointerup({ pointerId: 1 });
  assert.deepEqual(interacoes, [true]);
  eventosJanela.pointerup({ pointerId: 2 });

  assert.deepEqual(interacoes, [true, false]);
});
