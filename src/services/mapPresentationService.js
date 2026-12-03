import { validarPosicaoParaRota } from './routeProgressService.js';
import {
  extrairHorarioRegistroGps,
  LIMITE_IDADE_RECALCULO_ROTA_MS,
  LIMITE_POSICAO_DESATUALIZADA_MS,
  LIMITE_PRECISAO_ROTA_METROS,
  TOLERANCIA_HORARIO_FUTURO_MS,
} from './gpsPositionPolicy.js';

function coordenadaValida(ponto) {
  return Array.isArray(ponto) &&
    ponto.length >= 2 &&
    Number.isFinite(ponto[0]) &&
    ponto[0] >= -90 &&
    ponto[0] <= 90 &&
    Number.isFinite(ponto[1]) &&
    ponto[1] >= -180 &&
    ponto[1] <= 180;
}

function extrairCoordenadasValidas(posicao) {
  const latitude = posicao?.latitude == null || String(posicao.latitude).trim() === ''
    ? NaN
    : Number(posicao.latitude);
  const longitude = posicao?.longitude == null || String(posicao.longitude).trim() === ''
    ? NaN
    : Number(posicao.longitude);
  return Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
    ? { latitude, longitude }
    : null;
}

export function selecionarUltimasPosicoesConhecidas(posicoes) {
  const maisRecentes = new Map();
  for (const posicao of Array.isArray(posicoes) ? posicoes : []) {
    if (!posicao || posicao.temPosicaoGps === false) continue;
    const idViagem = String(posicao.viagemId ?? posicao.id_viagem ?? posicao.viagem_id ?? 'sem-viagem');
    const timestamp = extrairHorarioRegistroGps(posicao);
    const atual = maisRecentes.get(idViagem);
    if (
      !atual ||
      (Number.isFinite(timestamp) && (!Number.isFinite(atual.timestamp) || timestamp > atual.timestamp))
    ) {
      maisRecentes.set(idViagem, { posicao, timestamp });
    }
  }
  return Array.from(maisRecentes.values(), ({ posicao }) => posicao);
}

export function classificarPosicaoGps(posicao, agora = Date.now()) {
  if (!posicao || posicao.temPosicaoGps === false) {
    return { estado: 'sem_posicao', aceitaParaRota: false };
  }
  if (
    posicao.id_motorista != null &&
    String(posicao.motoristaId ?? '') !== String(posicao.id_motorista)
  ) {
    return { estado: 'motorista_divergente', aceitaParaRota: false };
  }

  const coordenadas = extrairCoordenadasValidas(posicao);
  if (!coordenadas) {
    return { estado: 'coordenadas_invalidas', aceitaParaRota: false };
  }

  const timestamp = extrairHorarioRegistroGps(posicao);
  if (!Number.isFinite(timestamp)) {
    return { estado: 'horario_indisponivel', coordenadas, aceitaParaRota: false };
  }
  if (timestamp > agora + TOLERANCIA_HORARIO_FUTURO_MS) {
    return { estado: 'horario_futuro', coordenadas, timestamp, aceitaParaRota: false };
  }

  const idadeMs = Math.max(0, agora - timestamp);
  const precisaoValor = posicao.precisao ?? posicao.precisao_m ?? posicao.accuracy;
  const precisao = precisaoValor == null || String(precisaoValor).trim() === ''
    ? NaN
    : Number(precisaoValor);
  const precisaoAceita = Number.isFinite(precisao) &&
    precisao >= 0 &&
    precisao <= LIMITE_PRECISAO_ROTA_METROS;
  const estado = idadeMs > LIMITE_POSICAO_DESATUALIZADA_MS
    ? 'desatualizada'
    : idadeMs > LIMITE_IDADE_RECALCULO_ROTA_MS
      ? 'fora_limite_recalculo'
      : 'recente';
  const recebidaEm = Date.parse(posicao.recebida_em ?? posicao.recebidaEm ?? '');
  const atrasoTransmissaoMs = Number.isFinite(recebidaEm) && recebidaEm > timestamp
    ? recebidaEm - timestamp
    : null;

  return {
    estado,
    coordenadas,
    timestamp,
    idadeMs,
    precisao,
    precisaoAceita,
    aceitaParaRota: estado === 'recente' && precisaoAceita,
    atrasoTransmissaoMs,
  };
}

export function formatarIdadePosicaoGps(idadeMs) {
  if (!Number.isFinite(idadeMs) || idadeMs < 0) return null;
  if (idadeMs < 60_000) return 'há menos de 1 minuto';
  const minutos = Math.floor(idadeMs / 60_000);
  if (idadeMs < 3_600_000) return `há ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}`;
  const horas = Math.floor(idadeMs / 3_600_000);
  if (idadeMs < 86_400_000) return `há ${horas} ${horas === 1 ? 'hora' : 'horas'}`;
  const dias = Math.floor(idadeMs / 86_400_000);
  return `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

export function formatarHorarioPosicaoGps(timestamp) {
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function formatarAtrasoSincronizacaoGps(atrasoMs) {
  if (!Number.isFinite(atrasoMs) || atrasoMs < 60_000) return null;
  return formatarIdadePosicaoGps(atrasoMs).replace(/^há /, '');
}

export function selecionarPosicoesAtuaisValidas(posicoes, agora = Date.now()) {
  const maisRecentes = new Map();
  for (const posicao of Array.isArray(posicoes) ? posicoes : []) {
    if (classificarPosicaoGps(posicao, agora).estado === 'motorista_divergente') continue;
    const validacao = validarPosicaoParaRota(posicao, agora);
    if (!validacao.valida) continue;
    const idViagem = String(posicao.viagemId ?? posicao.id_viagem ?? posicao.viagem_id ?? 'sem-viagem');
    const atual = maisRecentes.get(idViagem);
    if (!atual || validacao.posicao.timestamp > atual.timestamp) {
      maisRecentes.set(idViagem, { posicao, timestamp: validacao.posicao.timestamp });
    }
  }
  return Array.from(maisRecentes.values(), ({ posicao }) => posicao);
}

export function montarMarcadoresRota(rotas, origensReferencia = [], modoMotorista = false) {
  const marcadores = [];
  const origensAdicionadas = new Set();
  const destinosAdicionados = new Set();

  if (!modoMotorista) {
    for (const referencia of Array.isArray(origensReferencia) ? origensReferencia : []) {
      const id = String(referencia?.id ?? '');
      if (!id || origensAdicionadas.has(id) || !coordenadaValida(referencia?.coordenadas)) continue;
      origensAdicionadas.add(id);
      marcadores.push({
        id: `origem:${id}`,
        tipo: 'origem',
        coordenadas: referencia.coordenadas,
        rotulo: `Origem: ${referencia.origem}`,
      });
    }
  }

  for (const rota of Array.isArray(rotas) ? rotas : []) {
    const id = String(rota?.id ?? '');
    const pontos = Array.isArray(rota?.coordenadas) ? rota.coordenadas : [];
    if (!id || destinosAdicionados.has(id) || pontos.length < 2) continue;
    const destino = pontos[pontos.length - 1];
    if (!coordenadaValida(destino)) continue;
    destinosAdicionados.add(id);
    marcadores.push({
      id: `destino:${id}`,
      tipo: 'destino',
      coordenadas: destino,
      rotulo: `Destino: ${rota.destino ?? 'Destino / chegada'}`,
    });
  }

  return marcadores;
}

export function filtrarRotasAtivas(rotas, viagens, modoMotorista = false) {
  const viagensPorId = new Map(
    (Array.isArray(viagens) ? viagens : []).map((viagem) => [String(viagem?.id), viagem])
  );
  return (Array.isArray(rotas) ? rotas : []).filter((rota) => {
    const viagem = viagensPorId.get(String(rota?.id));
    if (!viagem || !String(viagem.destino ?? '').trim()) return false;
    if (!modoMotorista && !viagem.posicao) return false;
    return rota.motoristaId == null ||
      viagem.motoristaId == null ||
      String(rota.motoristaId) === String(viagem.motoristaId);
  });
}

export function obterPontosRecentralizacao({
  rotas = [],
  origensReferencia = [],
  posicoes = [],
  idsAtivos = [],
} = {}) {
  const ids = new Set(idsAtivos.map(String));
  if (ids.size === 0) return [];

  const pontos = [];
  const vistos = new Set();
  const adicionar = (ponto) => {
    if (!coordenadaValida(ponto)) return;
    const chave = `${ponto[0]},${ponto[1]}`;
    if (vistos.has(chave)) return;
    vistos.add(chave);
    pontos.push([ponto[0], ponto[1]]);
  };

  for (const rota of rotas) {
    if (ids.has(String(rota?.id))) {
      for (const ponto of rota.coordenadas || []) adicionar(ponto);
    }
  }
  for (const referencia of origensReferencia) {
    if (ids.has(String(referencia?.id))) adicionar(referencia.coordenadas);
  }
  for (const posicao of posicoes) {
    const idViagem = posicao.viagemId ?? posicao.id_viagem ?? posicao.viagem_id;
    if (idViagem == null && ids.size !== 1) continue;
    if (idViagem != null && !ids.has(String(idViagem))) continue;
    adicionar([Number(posicao.latitude), Number(posicao.longitude)]);
  }

  return pontos;
}
