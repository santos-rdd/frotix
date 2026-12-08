const listeners = new Set();

export function assinarSincronizacaoFinanceira(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notificarSincronizacaoFinanceira(resultado) {
  for (const listener of listeners) {
    try {
      const notificacao = listener(resultado);
      if (notificacao && typeof notificacao.catch === 'function') {
        notificacao.catch((erro) => {
          console.error('Erro ao atualizar interface financeira:', erro);
        });
      }
    } catch (erro) {
      console.error('Erro ao atualizar interface financeira:', erro);
    }
  }
}
