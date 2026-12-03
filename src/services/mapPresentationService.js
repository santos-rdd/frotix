import { validarPosicaoParaRota } from './routeProgressService.js';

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

export function selecionarPosicoesAtuaisValidas(posicoes, agora = Date.now()) {
  const maisRecentes = new Map();
  for (const posicao of Array.isArray(posicoes) ? posicoes : []) {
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
