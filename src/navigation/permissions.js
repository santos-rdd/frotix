const TELAS_GESTOR = new Set([
  'HomePage',
  'GestorHome',
  'userProfile',
  'uploadProof',
  'Viagens',
  'Veiculos',
  'Rotas',
  'DetalhesRota',
  'CadastroVeiculo',
  'CadastroRota',
  'Manutencao',
  'Relatorios',
]);

const TELAS_FINANCEIRO = new Set([
  'HomePage',
  'userProfile',
  'uploadProof',
  'TransactionForm',
  'Extrato',
  'Dividas',
  'DetalheDivida',
  'Relatorios',
  'Categorias',
]);

const TELAS_MOTORISTA = new Set([
  'HomePage',
  'Viagens',
  'Veiculos',
  'Rotas',
  'DetalhesRota',
  'userProfile',
  'TransactionForm',
  'Extrato',
  'Dividas',
  'DetalheDivida',
]);

export function podeAcessarTela(perfil, tela) {
  const perfilNormalizado = Number(perfil);
  if (perfilNormalizado === 1) return true;
  if (perfilNormalizado === 2) return TELAS_GESTOR.has(tela);
  if (perfilNormalizado === 3) return TELAS_FINANCEIRO.has(tela);
  if (perfilNormalizado === 4) return TELAS_MOTORISTA.has(tela);
  return false;
}
