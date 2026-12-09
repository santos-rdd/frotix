export function hashUsuarioDiagnostico(usuarioId) {
  if (!usuarioId) return null;

  let hash = 2166136261;
  for (const caractere of String(usuarioId)) {
    hash ^= caractere.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }

  return `u${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function gerarCorrelationIdSync(idLocal) {
  const valor = String(idLocal || '');
  if (/^[A-Za-z0-9._:-]{1,64}$/.test(valor)) return valor;
  return `sync_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizarCodigoDiagnostico(codigo) {
  const valor = String(codigo || '');
  return /^[A-Za-z0-9_.-]{1,64}$/.test(valor) ? valor : null;
}
