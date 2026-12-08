export const VALOR_MINIMO_CENTAVOS = 1;
export const VALOR_MAXIMO_CENTAVOS = 99_999_999;
export const LIMITE_COMPROVANTE_CENTAVOS = 1_000_000;
export const MAXIMO_PARCELAS_FINANCEIRAS = 360;

function converterTextoParaCentavos(valor) {
  const texto = String(valor ?? '').trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (!texto) return null;

  let parteInteira;
  let parteDecimal = '';

  if (/^\d+$/.test(texto)) {
    parteInteira = texto;
  } else if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(texto)) {
    const [inteira, decimal] = texto.replace(/\./g, '').split(',');
    parteInteira = inteira;
    parteDecimal = decimal || '';
  } else if (/^\d+(?:,\d{1,2})?$/.test(texto)) {
    [parteInteira, parteDecimal = ''] = texto.split(',');
  } else if (/^\d+\.\d{1,2}$/.test(texto)) {
    [parteInteira, parteDecimal = ''] = texto.split('.');
  } else {
    return null;
  }

  const centavos = Number(parteInteira) * 100 + Number(parteDecimal.padEnd(2, '0') || 0);
  return Number.isSafeInteger(centavos) &&
    centavos >= VALOR_MINIMO_CENTAVOS &&
    centavos <= VALOR_MAXIMO_CENTAVOS
    ? centavos
    : null;
}

export function valorParaCentavos(valor) {
  if (typeof valor === 'string') return converterTextoParaCentavos(valor);
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return null;
  const centavos = Math.round(valor * 100);
  if (
    !Number.isSafeInteger(centavos) ||
    valor !== centavos / 100 ||
    centavos < VALOR_MINIMO_CENTAVOS ||
    centavos > VALOR_MAXIMO_CENTAVOS
  ) {
    return null;
  }
  return centavos;
}

export function parcelasParaNumero(valor) {
  const texto = String(valor ?? '').trim();
  if (!/^\d+$/.test(texto)) return null;
  const quantidade = Number(texto);
  return Number.isInteger(quantidade) &&
    quantidade >= 2 &&
    quantidade <= MAXIMO_PARCELAS_FINANCEIRAS
    ? quantidade
    : null;
}

export function totalDividaEmCentavos(valorParcela, quantidadeParcelas) {
  const centavosParcela = valorParaCentavos(valorParcela);
  const quantidade = parcelasParaNumero(quantidadeParcelas);
  if (centavosParcela === null || quantidade === null) {
    return null;
  }

  const total = centavosParcela * quantidade;
  return Number.isSafeInteger(total) && total <= VALOR_MAXIMO_CENTAVOS ? total : null;
}

export function exigeComprovanteFinanceiro(valorCentavos) {
  return Number.isSafeInteger(valorCentavos) &&
    valorCentavos >= LIMITE_COMPROVANTE_CENTAVOS;
}

export function possuiDocumentoFinanceiro(anexos) {
  if (Array.isArray(anexos)) {
    return anexos.some((arquivo) => typeof arquivo?.uri === 'string' && arquivo.uri.trim().length > 0);
  }
  return ['comprovantes', 'documentos', 'fotos'].some((tipo) =>
    Array.isArray(anexos?.[tipo]) &&
    anexos[tipo].some((arquivo) => typeof arquivo?.uri === 'string' && arquivo.uri.trim().length > 0)
  );
}
