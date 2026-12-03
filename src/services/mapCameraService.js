import {
  LIMITE_IDADE_RECALCULO_ROTA_MS,
  LIMITE_PRECISAO_ROTA_METROS,
  TOLERANCIA_HORARIO_FUTURO_MS,
} from './gpsPositionPolicy.js';

export const PARAMETROS_CAMERA_RASTREAMENTO = Object.freeze({
  zoom: 16,
  deslocamentoVerticalRelativo: 0.14,
  idadeMaximaPosicaoMs: LIMITE_IDADE_RECALCULO_ROTA_MS,
  toleranciaHorarioFuturoMs: TOLERANCIA_HORARIO_FUTURO_MS,
  precisaoMaximaMetros: LIMITE_PRECISAO_ROTA_METROS,
  distanciaMinimaMovimentoMetros: 20,
  pausaManualMs: 60_000,
  duracaoAnimacaoSegundos: 0.65,
});

export const SCRIPT_CALCULAR_CENTRO_CAMERA = String.raw`
function calcularCentroCamera(mapa, decisao, criarPonto) {
  const pontoMotorista = mapa.project(
    [decisao.posicao.latitude, decisao.posicao.longitude],
    decisao.zoom
  );
  const deslocamento = mapa.getSize().y * decisao.deslocamentoVerticalRelativo;
  return mapa.unproject(
    pontoMotorista.subtract(criarPonto(0, deslocamento)),
    decisao.zoom
  );
}
`;

export const SCRIPT_RECENTRALIZAR_MAPA_GESTAO = String.raw`
function recentralizarMapaGestao(pontos) {
  if (!mapa || !Array.isArray(pontos)) return false;
  const validos = pontos.filter((ponto) =>
    Array.isArray(ponto) &&
    ponto.length >= 2 &&
    Number.isFinite(ponto[0]) &&
    ponto[0] >= -90 &&
    ponto[0] <= 90 &&
    Number.isFinite(ponto[1]) &&
    ponto[1] >= -180 &&
    ponto[1] <= 180
  );
  if (validos.length === 0) return false;
  usuarioMoveuMapa = false;
  executarMovimentoProgramatico(() => {
    if (validos.length > 1) {
      mapa.fitBounds(L.latLngBounds(validos), { padding: [50, 50], maxZoom: 15 });
    } else {
      mapa.setView(validos[0], Math.min(mapa.getZoom(), 15));
    }
  });
  enquadramentoComPosicaoFeito = true;
  return true;
}
`;

export const SCRIPT_INTERACAO_MAPA = String.raw`
function conectarInteracaoMapa(elemento, janela, reportar) {
  let ativa = false;
  const definirAtiva = (valor) => {
    if (ativa === valor) return;
    ativa = valor;
    reportar(ativa);
  };

  if (janela.PointerEvent) {
    const ponteiros = new Set();
    const iniciar = (evento) => {
      ponteiros.add(evento.pointerId);
      definirAtiva(true);
    };
    const encerrar = (evento) => {
      ponteiros.delete(evento.pointerId);
      if (ponteiros.size === 0) definirAtiva(false);
    };
    elemento.addEventListener('pointerdown', iniciar);
    janela.addEventListener('pointerup', encerrar);
    janela.addEventListener('pointercancel', encerrar);
    janela.addEventListener('blur', () => {
      ponteiros.clear();
      definirAtiva(false);
    });
    return;
  }

  let toquesAtivos = 0;
  const iniciarToque = () => {
    toquesAtivos += 1;
    definirAtiva(true);
  };
  const encerrarToque = (evento) => {
    toquesAtivos = Math.max(0, evento.touches?.length ?? 0);
    if (toquesAtivos === 0) definirAtiva(false);
  };
  const iniciarMouse = () => definirAtiva(true);
  const encerrarMouse = () => {
    toquesAtivos = 0;
    definirAtiva(false);
  };
  elemento.addEventListener('touchstart', iniciarToque, { passive: true });
  janela.addEventListener('touchend', encerrarToque, { passive: true });
  janela.addEventListener('touchcancel', encerrarToque, { passive: true });
  elemento.addEventListener('mousedown', iniciarMouse);
  janela.addEventListener('mouseup', encerrarMouse);
  janela.addEventListener('blur', encerrarMouse);
}
`;

export const SCRIPT_DECISOR_CAMERA_RASTREAMENTO = String.raw`
function decidirCameraRastreamento(
  posicao,
  estado,
  agora = Date.now(),
  parametros = PARAMETROS_CAMERA_RASTREAMENTO
) {
  const numeroValido = (valor) => (
    (typeof valor === 'number' || typeof valor === 'string') &&
    !(typeof valor === 'string' && !valor.trim()) &&
    Number.isFinite(Number(valor))
  );
  const latitudeBruta = posicao?.latitude;
  const longitudeBruta = posicao?.longitude;
  const latitude = numeroValido(latitudeBruta) ? Number(latitudeBruta) : NaN;
  const longitude = numeroValido(longitudeBruta) ? Number(longitudeBruta) : NaN;
  const horarioBruto = posicao?.registradaEm ?? posicao?.registrada_em ?? posicao?.timestamp;
  const horario = typeof horarioBruto === 'number' ? horarioBruto : Date.parse(horarioBruto);
  const precisaoBruta = posicao?.precisao ?? posicao?.precisao_m ?? posicao?.accuracy;
  const precisao = precisaoBruta == null ||
    (typeof precisaoBruta === 'string' && !precisaoBruta.trim())
    ? NaN
    : Number(precisaoBruta);

  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180 ||
    !Number.isFinite(horario) ||
    horario > agora + parametros.toleranciaHorarioFuturoMs ||
    agora - horario > parametros.idadeMaximaPosicaoMs ||
    !Number.isFinite(precisao) ||
    precisao < 0 ||
    precisao > parametros.precisaoMaximaMetros
  ) {
    return { acao: 'ignorar', motivo: 'posicao_nao_confiavel' };
  }

  if (estado?.monitorarTodas) {
    return { acao: 'ignorar', motivo: 'monitoramento_coletivo' };
  }

  const seguindo = Boolean(estado?.acompanhamentoAtivo);
  const ultimaInteracaoManual = Number(estado?.ultimaInteracaoManualEm);
  if (
    !seguindo &&
    Number.isFinite(ultimaInteracaoManual) &&
    agora - ultimaInteracaoManual < parametros.pausaManualMs
  ) {
    return { acao: 'pausada', motivo: 'interacao_manual' };
  }

  return {
    acao: 'acompanhar',
    retomada: !seguindo,
    posicao: { latitude, longitude, horario, precisao },
    zoom: parametros.zoom,
    deslocamentoVerticalRelativo: parametros.deslocamentoVerticalRelativo,
    distanciaMinimaMovimentoMetros: parametros.distanciaMinimaMovimentoMetros,
    duracaoAnimacaoSegundos: parametros.duracaoAnimacaoSegundos,
  };
}
`;
