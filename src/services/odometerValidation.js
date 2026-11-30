export function validarHodometroFinal(hodometroInicial, hodometroFinal) {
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

  return null;
}
