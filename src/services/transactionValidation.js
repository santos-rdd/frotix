import {
  exigeComprovanteFinanceiro,
  parcelasParaNumero,
  possuiDocumentoFinanceiro,
  totalDividaEmCentavos,
  valorParaCentavos,
} from '../../shared/financialRules.js';

export function validarLancamentoFinanceiro(
  formData,
  actionType,
  { exigirDocumento = false, anexos = formData?.anexos } = {}
) {
  if (!String(formData?.descricao || '').trim()) {
    return { titulo: 'Campo obrigatório', mensagem: 'Informe a descrição.' };
  }

  const centavosParcela = valorParaCentavos(formData?.valorParcela);
  if (centavosParcela === null) {
    return {
      titulo: 'Valor inválido',
      mensagem: 'Informe um valor entre R$ 0,01 e R$ 999.999,99, com no máximo duas casas decimais.',
    };
  }

  let centavosTotal = centavosParcela;
  if (actionType === 'divida') {
    const parcelas = parcelasParaNumero(formData?.quantidadeParcelas);
    if (parcelas === null) {
      return {
        titulo: 'Parcelas',
        mensagem: 'Uma dívida precisa ter de 2 a 360 parcelas. Para pagamento único, registre uma saída.',
      };
    }
    centavosTotal = totalDividaEmCentavos(centavosParcela / 100, parcelas);
    if (centavosTotal === null) {
      return { titulo: 'Valor inválido', mensagem: 'O total da dívida não pode ultrapassar R$ 999.999,99.' };
    }

    if (String(formData?.valorQuitacaoAntecipada ?? '').trim()) {
      const centavosQuitacao = valorParaCentavos(formData.valorQuitacaoAntecipada);
      if (centavosQuitacao === null || centavosQuitacao > centavosTotal) {
        return {
          titulo: 'Valor inválido',
          mensagem: 'Informe uma quitação entre R$ 0,01 e o valor total da dívida.',
        };
      }
    }
  }

  if (
    exigirDocumento &&
    exigeComprovanteFinanceiro(centavosTotal) &&
    !possuiDocumentoFinanceiro(anexos)
  ) {
    return {
      titulo: 'Comprovante obrigatório',
      mensagem: 'Anexe um comprovante ou documento para lançamentos de R$ 10.000,00 ou mais.',
    };
  }

  return null;
}
