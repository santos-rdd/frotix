import {
  extrairHorarioRegistroGps,
  LIMITE_IDADE_RECALCULO_ROTA_MS,
  LIMITE_PRECISAO_ROTA_METROS,
  TOLERANCIA_HORARIO_FUTURO_MS,
} from './gpsPositionPolicy.js';

const RAIO_TERRA_METROS = 6_371_000;

export const PARAMETROS_RECALCULO_ROTA = Object.freeze({
  idadeMaximaPosicaoMs: LIMITE_IDADE_RECALCULO_ROTA_MS,
  precisaoMaximaMetros: LIMITE_PRECISAO_ROTA_METROS,
  toleranciaHorarioFuturoMs: TOLERANCIA_HORARIO_FUTURO_MS,
  distanciaMinimaRecalculoMetros: 500,
  desvioMinimoMetros: 120,
  pontosConsecutivosDesvio: 2,
  intervaloMinimoRecalculoMs: 30_000,
  debounceMs: 3_000,
});

function extrairPrecisao(posicao) {
  return posicao?.precisao ?? posicao?.precisao_m ?? posicao?.accuracy ?? null;
}

export function validarPosicaoParaRota(posicao, agora = Date.now(), parametros = PARAMETROS_RECALCULO_ROTA) {
  const latitudeBruta = posicao?.latitude;
  const longitudeBruta = posicao?.longitude;
  const latitude = latitudeBruta == null || (typeof latitudeBruta === 'string' && !latitudeBruta.trim())
    ? NaN
    : Number(latitudeBruta);
  const longitude = longitudeBruta == null || (typeof longitudeBruta === 'string' && !longitudeBruta.trim())
    ? NaN
    : Number(longitudeBruta);
  const timestamp = extrairHorarioRegistroGps(posicao);
  const precisaoValor = extrairPrecisao(posicao);
  const precisao = precisaoValor == null ||
    (typeof precisaoValor === 'string' && !precisaoValor.trim())
    ? NaN
    : Number(precisaoValor);

  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { valida: false, motivo: 'coordenadas_invalidas' };
  }
  if (!Number.isFinite(timestamp)) return { valida: false, motivo: 'horario_ausente' };
  if (timestamp > agora + parametros.toleranciaHorarioFuturoMs) {
    return { valida: false, motivo: 'horario_futuro' };
  }
  if (agora - timestamp > parametros.idadeMaximaPosicaoMs) {
    return { valida: false, motivo: 'posicao_antiga' };
  }
  if (!Number.isFinite(precisao) || precisao < 0 || precisao > parametros.precisaoMaximaMetros) {
    return { valida: false, motivo: 'precisao_insuficiente' };
  }

  return {
    valida: true,
    posicao: { latitude, longitude, timestamp, precisao },
  };
}

export function obterPosicaoHistoricaParaRotaReferencia(
  posicao,
  agora = Date.now(),
  parametros = PARAMETROS_RECALCULO_ROTA
) {
  const validacao = validarPosicaoParaRota(posicao, agora, parametros);
  if (validacao.motivo !== 'posicao_antiga') return null;

  const validacaoHistorica = validarPosicaoParaRota(posicao, agora, {
    ...parametros,
    idadeMaximaPosicaoMs: Infinity,
  });
  return validacaoHistorica.valida ? validacaoHistorica.posicao : null;
}

function geometriaValida(resultado) {
  const coordenadas = resultado?.coordenadas;
  return resultado?.sucesso === true &&
    Array.isArray(coordenadas) &&
    coordenadas.length >= 2 &&
    coordenadas.every((ponto) =>
      Array.isArray(ponto) &&
      ponto.length >= 2 &&
      Number.isFinite(ponto[0]) &&
      Number.isFinite(ponto[1])
    );
}

export async function calcularRotaReferenciaHistorica({
  posicao,
  destino,
  calcularRota,
  agora = Date.now(),
  parametros = PARAMETROS_RECALCULO_ROTA,
}) {
  const origem = obterPosicaoHistoricaParaRotaReferencia(posicao, agora, parametros);
  const destinoNormalizado = String(destino ?? '').trim();
  if (!origem || !destinoNormalizado || typeof calcularRota !== 'function') return null;

  const resultado = await calcularRota(origem, destinoNormalizado);
  if (!geometriaValida(resultado)) {
    return {
      sucesso: false,
      erro: resultado?.erro || 'Não foi possível calcular a rota de referência.',
    };
  }

  return {
    sucesso: true,
    coordenadas: resultado.coordenadas,
    destino: destinoNormalizado,
    origem,
    referenciaHistorica: true,
  };
}

export function distanciaEntrePosicoesMetros(a, b) {
  const latitudeA = a.latitude * Math.PI / 180;
  const latitudeB = b.latitude * Math.PI / 180;
  const diferencaLatitude = latitudeB - latitudeA;
  const diferencaLongitude = (b.longitude - a.longitude) * Math.PI / 180;
  const h =
    Math.sin(diferencaLatitude / 2) ** 2 +
    Math.cos(latitudeA) * Math.cos(latitudeB) * Math.sin(diferencaLongitude / 2) ** 2;
  return 2 * RAIO_TERRA_METROS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function distanciaDaPosicaoAteRotaMetros(posicao, coordenadas) {
  if (!Array.isArray(coordenadas) || coordenadas.length < 2) return Infinity;

  const latitudeReferencia = posicao.latitude * Math.PI / 180;
  const escalaLongitude = 111_320 * Math.cos(latitudeReferencia);
  const escalaLatitude = 110_574;
  let menorDistancia = Infinity;

  for (let indice = 1; indice < coordenadas.length; indice += 1) {
    const anterior = coordenadas[indice - 1];
    const seguinte = coordenadas[indice];
    if (!Array.isArray(anterior) || !Array.isArray(seguinte)) continue;

    const ax = (anterior[1] - posicao.longitude) * escalaLongitude;
    const ay = (anterior[0] - posicao.latitude) * escalaLatitude;
    const bx = (seguinte[1] - posicao.longitude) * escalaLongitude;
    const by = (seguinte[0] - posicao.latitude) * escalaLatitude;
    const dx = bx - ax;
    const dy = by - ay;
    const comprimento = dx * dx + dy * dy;
    const fracao = comprimento === 0
      ? 0
      : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / comprimento));
    const distancia = Math.hypot(ax + fracao * dx, ay + fracao * dy);
    menorDistancia = Math.min(menorDistancia, distancia);
  }

  return menorDistancia;
}

export function criarControladorRota({
  calcularRota,
  aoAtualizarRota = () => {},
  aoFalhar = () => {},
  agora = () => Date.now(),
  agendar = setTimeout,
  cancelarAgendamento = clearTimeout,
  parametros = {},
}) {
  const limites = { ...PARAMETROS_RECALCULO_ROTA, ...parametros };
  let destinoAtual = null;
  let rotaAtual = null;
  let ultimaPosicao = null;
  let ultimaTimestamp = null;
  let distanciaDesdeCalculo = 0;
  let pontosForaDaRota = 0;
  let ultimaSolicitacaoEm = null;
  let motivoPendente = null;
  let timer = null;
  let requisicaoAtiva = null;
  let geracao = 0;
  let encerrado = false;

  const limparTimer = () => {
    if (timer !== null) cancelarAgendamento(timer);
    timer = null;
  };

  const prioridadeMotivo = (motivo) => (motivo === 'desvio' ? 2 : motivo === 'progresso' ? 1 : 0);

  function programarRecalculo(motivo) {
    if (motivoPendente === null || prioridadeMotivo(motivo) > prioridadeMotivo(motivoPendente)) {
      motivoPendente = motivo;
    }
    if (encerrado || timer !== null || requisicaoAtiva) return;

    const instante = agora();
    const aguardarIntervalo = ultimaSolicitacaoEm === null
      ? 0
      : Math.max(0, ultimaSolicitacaoEm + limites.intervaloMinimoRecalculoMs - instante);
    const aguardarDebounce = ultimaSolicitacaoEm === null && motivoPendente === 'inicial'
      ? 0
      : limites.debounceMs;
    timer = agendar(() => {
      timer = null;
      return executarRecalculo();
    }, Math.max(aguardarIntervalo, aguardarDebounce));
  }

  async function executarRecalculo() {
    if (encerrado || requisicaoAtiva || !motivoPendente || !destinoAtual) return;

    const validacao = validarPosicaoParaRota(ultimaPosicao, agora(), limites);
    if (!validacao.valida) {
      motivoPendente = null;
      return;
    }

    const instante = agora();
    const tempoRestante = ultimaSolicitacaoEm === null
      ? 0
      : ultimaSolicitacaoEm + limites.intervaloMinimoRecalculoMs - instante;
    if (tempoRestante > 0) {
      programarRecalculo(motivoPendente);
      return;
    }

    const motivo = motivoPendente;
    const origem = validacao.posicao;
    const destino = destinoAtual;
    const geracaoDaRequisicao = geracao;
    const distanciaNoInicio = distanciaDesdeCalculo;
    motivoPendente = null;
    ultimaSolicitacaoEm = instante;

    const requisicao = Promise.resolve().then(() => calcularRota(origem, destino));
    requisicaoAtiva = requisicao;
    try {
      const resultado = await requisicao;
      if (geracaoDaRequisicao !== geracao || encerrado) return;
      if (!geometriaValida(resultado)) {
        aoFalhar(new Error(resultado?.erro || 'Não foi possível recalcular o trajeto.'));
        return;
      }

      rotaAtual = { coordenadas: resultado.coordenadas, destino, origem, motivo };
      distanciaDesdeCalculo = Math.max(0, distanciaDesdeCalculo - distanciaNoInicio);
      pontosForaDaRota = 0;
      aoAtualizarRota(rotaAtual);
    } catch (erro) {
      if (geracaoDaRequisicao === geracao && !encerrado) aoFalhar(erro);
    } finally {
      requisicaoAtiva = null;
      if (motivoPendente && !encerrado) programarRecalculo(motivoPendente);
    }
  }

  function atualizar(posicao, destino) {
    if (encerrado) return { aceita: false, motivo: 'controlador_encerrado' };
    const proximoDestino = String(destino ?? '').trim();
    if (!proximoDestino) return { aceita: false, motivo: 'destino_ausente' };

    if (proximoDestino !== destinoAtual) {
      limparTimer();
      geracao += 1;
      destinoAtual = proximoDestino;
      rotaAtual = null;
      ultimaPosicao = null;
      ultimaTimestamp = null;
      distanciaDesdeCalculo = 0;
      pontosForaDaRota = 0;
      ultimaSolicitacaoEm = null;
      motivoPendente = null;
      aoAtualizarRota(null);
    }

    const validacao = validarPosicaoParaRota(posicao, agora(), limites);
    if (!validacao.valida) return { aceita: false, motivo: validacao.motivo };

    const novaPosicao = validacao.posicao;
    if (ultimaTimestamp !== null && novaPosicao.timestamp <= ultimaTimestamp) {
      return { aceita: false, motivo: 'posicao_repetida' };
    }

    if (ultimaPosicao) {
      const intervalo = novaPosicao.timestamp - ultimaPosicao.timestamp;
      if (intervalo <= limites.idadeMaximaPosicaoMs) {
        distanciaDesdeCalculo += distanciaEntrePosicoesMetros(ultimaPosicao, novaPosicao);
      } else {
        distanciaDesdeCalculo = 0;
        pontosForaDaRota = 0;
        if (rotaAtual) {
          ultimaPosicao = novaPosicao;
          ultimaTimestamp = novaPosicao.timestamp;
          programarRecalculo('progresso');
          return { aceita: true, motivo: 'progresso' };
        }
      }
    }
    ultimaPosicao = novaPosicao;
    ultimaTimestamp = novaPosicao.timestamp;

    if (!rotaAtual) {
      programarRecalculo('inicial');
      return { aceita: true, motivo: 'rota_inicial' };
    }

    const distanciaAteRota = distanciaDaPosicaoAteRotaMetros(novaPosicao, rotaAtual.coordenadas);
    pontosForaDaRota = distanciaAteRota > limites.desvioMinimoMetros
      ? pontosForaDaRota + 1
      : 0;

    if (pontosForaDaRota >= limites.pontosConsecutivosDesvio) {
      programarRecalculo('desvio');
      return { aceita: true, motivo: 'desvio' };
    }
    if (distanciaDesdeCalculo >= limites.distanciaMinimaRecalculoMetros) {
      programarRecalculo('progresso');
      return { aceita: true, motivo: 'progresso' };
    }
    return { aceita: true, motivo: null };
  }

  function encerrar() {
    encerrado = true;
    geracao += 1;
    motivoPendente = null;
    limparTimer();
  }

  return {
    atualizar,
    encerrar,
    obterRota: () => rotaAtual,
  };
}
