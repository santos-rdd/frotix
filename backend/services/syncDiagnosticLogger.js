import { hashUsuarioDiagnostico, normalizarCodigoDiagnostico } from '../../shared/syncDiagnostics.js';

function identificadorSeguro(valor) {
  const texto = String(valor || '');
  return /^[A-Za-z0-9._:-]{1,64}$/.test(texto) ? texto : null;
}

export function correlationIdDaRequisicao(req) {
  return identificadorSeguro(req?.syncCorrelationId || req?.headers?.['x-correlation-id']);
}

export function logSyncDiagnostic(evento, dados = {}) {
  const entrada = {
    component: 'financial-sync',
    event: evento,
    timestamp: new Date().toISOString(),
    correlationId: identificadorSeguro(dados.correlationId),
    idLocal: identificadorSeguro(dados.idLocal),
    usuarioRef: hashUsuarioDiagnostico(dados.usuarioId),
    method: /^[A-Z]{3,8}$/.test(String(dados.method || '')) ? dados.method : null,
    route: /^\/[A-Za-z0-9_./:-]{1,120}$/.test(String(dados.route || '')) ? dados.route : null,
    httpStatus: Number.isInteger(dados.httpStatus) ? dados.httpStatus : null,
    stage: /^[a-z0-9_]{1,48}$/i.test(String(dados.stage || '')) ? dados.stage : null,
    errorCode: normalizarCodigoDiagnostico(dados.errorCode),
    technicalMessage: /^[A-Za-z0-9 _.-]{1,96}$/.test(String(dados.technicalMessage || ''))
      ? dados.technicalMessage
      : null,
    remoteId: identificadorSeguro(dados.remoteId),
    details: dados.details || null,
  };
  console.log(JSON.stringify(entrada));
}
