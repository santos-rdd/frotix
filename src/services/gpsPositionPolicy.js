export const LIMITE_IDADE_RECALCULO_ROTA_MS = 90_000;
export const LIMITE_POSICAO_DESATUALIZADA_MS = 120_000;
export const LIMITE_PRECISAO_ROTA_METROS = 100;
export const TOLERANCIA_HORARIO_FUTURO_MS = 5_000;

export function extrairHorarioRegistroGps(posicao) {
  const valor = posicao?.registrada_em ?? posicao?.registradaEm ?? posicao?.timestamp;
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : NaN;
  return Date.parse(valor);
}
