function roleDaChaveSupabase(chave) {
  if (chave.startsWith('sb_secret_')) return 'service_role';
  if (chave.startsWith('sb_publishable_')) return 'anon';

  const partes = chave.split('.');
  if (partes.length !== 3) return null;

  try {
    const payload = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8'));
    return typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

export function obterChaveServiceRole(ambiente = process.env) {
  const chaveNova = ambiente.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const chaveLegada = chaveNova ? null : ambiente.SUPABASE_KEY?.trim();
  const chave = chaveNova || chaveLegada;

  if (!chave) {
    throw new Error('Configure SUPABASE_SERVICE_ROLE_KEY no backend.');
  }

  if (roleDaChaveSupabase(chave) !== 'service_role') {
    throw new Error('A chave administrativa do backend deve ser uma chave Supabase service_role.');
  }

  return chave;
}
