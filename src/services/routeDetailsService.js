export function montarDetalhesDaViagem(viagem) {
  return {
    ...viagem,
    status: viagem.status || 'em_transito',
    hodometroInicial: viagem.hodometroInicial ?? viagem.km_inicial,
  };
}
