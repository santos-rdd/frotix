export const DISTANCIA_MAXIMA_SEM_CONFIRMACAO_KM = 3000;

export function validarHodometroFinal(
  hodometroInicial,
  hodometroFinal,
  { confirmarDistanciaElevada = false } = {}
) {
  const inicial = Number(hodometroInicial);
  const final = Number(hodometroFinal);

  if (!Number.isFinite(inicial) || inicial < 0) {
    return { mensagem: 'O hodômetro inicial da viagem é inválido.' };
  }
  if (!Number.isFinite(final) || final < 0 || final <= inicial) {
    return {
      mensagem: `Informe um valor maior que ${inicial.toLocaleString('pt-BR')} km.`,
    };
  }

  const distancia = final - inicial;
  if (distancia > DISTANCIA_MAXIMA_SEM_CONFIRMACAO_KM && !confirmarDistanciaElevada) {
    return {
      confirmacaoNecessaria: true,
      mensagem: `A viagem registra ${distancia.toLocaleString('pt-BR')} km. Confirme se o hodômetro final foi digitado corretamente.`,
    };
  }

  return null;
}
