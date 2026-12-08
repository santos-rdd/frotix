import {
  abrirBanco,
  listarTransacoesPorUsuario,
  obterDadoLocal,
  salvarDadoLocal,
} from '../database/index.js';
import { totalDividaEmCentavos } from '../../shared/financialRules.js';

const RESUMO_CONFIRMADO = 'resumo_financeiro_confirmado';
const ATIVIDADES_CONFIRMADAS = 'atividades_financeiras_confirmadas';
const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const emCentavos = (valor) => {
  const numero = Number(valor);
  return Number.isFinite(numero) ? Math.round(numero * 100) : 0;
};

const emReais = (centavos) => Number((centavos / 100).toFixed(2));
const lerCampo = (item, camelCase, snakeCase) => item?.[camelCase] ?? item?.[snakeCase];

export async function listarTransacoesFinanceirasLocais(usuarioId) {
  if (!usuarioId) return [];
  const db = await abrirBanco();
  return listarTransacoesPorUsuario(db, usuarioId);
}

export async function obterResumoFinanceiroConfirmado(usuarioId) {
  if (!usuarioId) return null;
  const db = await abrirBanco();
  return obterDadoLocal(db, usuarioId, RESUMO_CONFIRMADO);
}

export async function salvarResumoFinanceiroConfirmado(usuarioId, resumo) {
  if (!usuarioId || !resumo?.sucesso) return;
  const db = await abrirBanco();
  await salvarDadoLocal(db, usuarioId, RESUMO_CONFIRMADO, resumo);
}

export async function obterAtividadesFinanceirasConfirmadas(usuarioId) {
  if (!usuarioId) return [];
  const db = await abrirBanco();
  const atividades = await obterDadoLocal(db, usuarioId, ATIVIDADES_CONFIRMADAS);
  return Array.isArray(atividades) ? atividades : [];
}

export async function salvarAtividadesFinanceirasConfirmadas(usuarioId, atividades) {
  if (!usuarioId || !Array.isArray(atividades)) return;
  const db = await abrirBanco();
  await salvarDadoLocal(db, usuarioId, ATIVIDADES_CONFIRMADAS, atividades);
}

function transacoesPendentes(transacoes, idsRemotos = new Set()) {
  return (Array.isArray(transacoes) ? transacoes : []).filter((item) => {
    const idLocal = String(item.idLocal || item.id || '');
    const status = String(lerCampo(item, 'statusSync', 'status_sync') || 'PENDENTE').toUpperCase();
    const idRemoto = lerCampo(item, 'idRemoto', 'id_remoto');
    return status !== 'SINCRONIZADO' && !idRemoto && !idsRemotos.has(idLocal);
  });
}

export function combinarResumoFinanceiro(resumoConfirmado, transacoesLocais) {
  if (!resumoConfirmado?.sucesso) return resumoConfirmado || null;

  const idsRemotos = new Set(
    (Array.isArray(resumoConfirmado.itens) ? resumoConfirmado.itens : [])
      .map((item) => item.idLocal || item.id_local)
      .filter(Boolean)
      .map(String)
  );
  const pendentes = transacoesPendentes(transacoesLocais, idsRemotos);
  let totalEntradas = emCentavos(resumoConfirmado.totalEntradas);
  let totalSaidas = emCentavos(resumoConfirmado.totalSaidas);
  const detalhes = resumoConfirmado.detalhes
    ? { ...resumoConfirmado.detalhes }
    : null;
  const itens = Array.isArray(resumoConfirmado.itens)
    ? [...resumoConfirmado.itens]
    : [];

  for (const transacao of pendentes) {
    const tipo = String(transacao.tipo || '').toUpperCase();
    const valorCentavos = emCentavos(transacao.valor ?? transacao.valorParcela);
    if (tipo === 'ENTRADA') {
      totalEntradas += valorCentavos;
      if (detalhes) {
        detalhes.somaEntradas = emReais(emCentavos(detalhes.somaEntradas) + valorCentavos);
      }
      itens.push({ id: transacao.id, idLocal: transacao.id, tipo, valor: emReais(valorCentavos), status: 'PENDENTE_SYNC' });
    } else if (tipo === 'SAIDA') {
      totalSaidas += valorCentavos;
      if (detalhes) {
        detalhes.somaSaidas = emReais(emCentavos(detalhes.somaSaidas) + valorCentavos);
      }
      itens.push({ id: transacao.id, idLocal: transacao.id, tipo, valor: emReais(valorCentavos), status: 'PENDENTE_SYNC' });
    } else if (tipo === 'DIVIDA') {
      const totalDividaCentavos = totalDividaEmCentavos(
        valorCentavos / 100,
        lerCampo(transacao, 'quantidadeParcelas', 'quantidade_parcelas')
      ) ?? valorCentavos;
      totalSaidas += totalDividaCentavos;
      if (detalhes) {
        detalhes.somaParcelasDivida = emReais(emCentavos(detalhes.somaParcelasDivida) + totalDividaCentavos);
        detalhes.dividasPendentes = emReais(emCentavos(detalhes.dividasPendentes) + totalDividaCentavos);
      }
      itens.push({
        id: transacao.id,
        idLocal: transacao.id,
        tipo,
        valorTotal: emReais(totalDividaCentavos),
        totalParcelas: lerCampo(transacao, 'quantidadeParcelas', 'quantidade_parcelas'),
        valorParcela: emReais(valorCentavos),
        status: 'PENDENTE_SYNC',
      });
    }
  }

  return {
    ...resumoConfirmado,
    totalEntradas: emReais(totalEntradas),
    totalSaidas: emReais(totalSaidas),
    ...(detalhes ? { detalhes } : {}),
    itens,
  };
}

function formatarDataLocal(valor) {
  if (!valor) return '';
  const texto = String(valor);
  const ddMMyyyy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
  const partes = ddMMyyyy
    ? [Number(ddMMyyyy[3]), Number(ddMMyyyy[2]), Number(ddMMyyyy[1])]
    : texto.split('T')[0].split('-').map(Number);
  const [ano, mes, dia] = partes;
  if (!ano || !mes || !dia || !MESES[mes - 1]) return texto;
  return `${dia} ${MESES[mes - 1]}`;
}

function formatarValorAtividade(tipo, centavos) {
  const sinal = tipo === 'ENTRADA' ? '+' : '-';
  const valor = Math.abs(centavos / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sinal} R$ ${valor}`;
}

function atividadeLocal(transacao) {
  const tipo = String(transacao.tipo || '').toUpperCase();
  const valorCentavos = emCentavos(transacao.valor ?? transacao.valorParcela);
  const statusSync = String(lerCampo(transacao, 'statusSync', 'status_sync') || 'PENDENTE').toUpperCase();
  const pendenteSync = statusSync !== 'SINCRONIZADO';
  const estadosSync = {
    AGUARDANDO_AUTENTICACAO: 'Aguardando autenticação para sincronizar',
    AGUARDANDO_REENVIO: 'Aguardando nova tentativa de sincronização',
    FALHA_SYNC: 'Falha ao sincronizar',
  };
  const data = tipo === 'DIVIDA'
    ? transacao.vencimento_primeira || transacao.vencimentoPrimeira || transacao.data
    : transacao.data;
  return {
    id: String(transacao.idLocal || transacao.id),
    idLocal: String(transacao.idLocal || transacao.id),
    titulo: transacao.descricao,
    tipo: tipo.toLowerCase(),
    data: formatarDataLocal(data),
    dataISO: data,
    createdAt: transacao.criado_em || transacao.criadoEm || transacao.atualizado_em,
    valor: formatarValorAtividade(tipo, valorCentavos),
    saldoApos: pendenteSync ? estadosSync[statusSync] || 'Pendente de sincronização' : 'Dívida registrada',
    statusSync: pendenteSync ? statusSync : 'SINCRONIZADO',
  };
}

function timestampAtividade(item) {
  const data = item.createdAt || item.created_at || item.dataISO || item.data_lancamento;
  if (!data) return 0;
  const timestamp = Date.parse(String(data).includes('T') ? data : `${data}T12:00:00`);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export function combinarAtividadesRecentes(atividadesConfirmadas, transacoesLocais, limite = 4) {
  const remotas = (Array.isArray(atividadesConfirmadas) ? atividadesConfirmadas : [])
    .map((item) => {
      const idLocal = item.idLocal || item.id_local || null;
      return {
        ...item,
        id: String(idLocal || item.id),
        ...(idLocal ? { idLocal: String(idLocal) } : {}),
      };
    });
  const idsRemotos = new Set();
  for (const item of remotas) {
    if (item.id) idsRemotos.add(String(item.id));
    if (item.idLocal) idsRemotos.add(String(item.idLocal));
  }

  const locais = (Array.isArray(transacoesLocais) ? transacoesLocais : [])
    .filter((transacao) => {
      const tipo = String(transacao.tipo || '').toUpperCase();
      const status = String(lerCampo(transacao, 'statusSync', 'status_sync') || 'PENDENTE').toUpperCase();
      const id = String(transacao.idLocal || transacao.id || '');
      const idRemoto = lerCampo(transacao, 'idRemoto', 'id_remoto');
      const pendente = status !== 'SINCRONIZADO' && !idRemoto;
      const dividaSincronizadaSemAtividadeRemota = tipo === 'DIVIDA' && status === 'SINCRONIZADO' && !idsRemotos.has(id);
      return (pendente || dividaSincronizadaSemAtividadeRemota) && !idsRemotos.has(id);
    })
    .map(atividadeLocal);

  return [...remotas, ...locais]
    .sort((a, b) => timestampAtividade(b) - timestampAtividade(a))
    .slice(0, Math.max(0, limite));
}
