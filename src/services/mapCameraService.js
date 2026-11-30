export const PARAMETROS_CAMERA_RASTREAMENTO = Object.freeze({
  zoom: 16,
  deslocamentoVerticalRelativo: 0.14,
  idadeMaximaPosicaoMs: 90_000,
  toleranciaHorarioFuturoMs: 5_000,
  precisaoMaximaMetros: 100,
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
