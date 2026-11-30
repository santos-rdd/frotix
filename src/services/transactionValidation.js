function parsearValor(valor) {
  const texto = String(valor ?? '').trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(texto)) return NaN;
  return Number(texto);
}

export function validarLancamentoFinanceiro(formData, actionType) {
  if (!String(formData?.descricao || '').trim()) {
    return { titulo: 'Campo obrigatório', mensagem: 'Informe a descrição.' };
  }

  const valor = parsearValor(formData?.valorParcela);
  if (!Number.isFinite(valor) || valor <= 0) {
    return { titulo: 'Valor inválido', mensagem: 'Informe um valor maior que zero.' };
  }

  if (actionType === 'divida') {
    const parcelas = String(formData?.quantidadeParcelas ?? '').trim();
    if (!/^\d+$/.test(parcelas) || Number(parcelas) < 2) {
      return {
        titulo: 'Parcelas',
        mensagem: 'Uma dívida precisa ter pelo menos 2 parcelas. Para pagamento único, registre uma saída.',
      };
    }
  }

  return null;
}
