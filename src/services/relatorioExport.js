import { STATUS_ROTA, formatarKm, formatarMoeda } from '../constants/frota.js';

const PREFIXO_FORMULA_CSV = /^[\s\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]*[=+\-@]/;
const ENTIDADES_HTML = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escaparHtmlTexto = (valor) =>
  String(valor ?? '').replace(/[&<>"']/g, (caractere) => ENTIDADES_HTML[caractere]);

function gerarHtml(rel, periodoLabel) {
  const linhasRotas = rel.rotasPeriodo
    .map((r) => {
      const gasto = r.despesas.reduce((s, d) => s + d.valor, 0);
      return `<tr><td>${escaparHtmlTexto(r.dataInicial || '-')}</td><td>${escaparHtmlTexto(r.origem)} → ${escaparHtmlTexto(r.destino)}</td><td>${
        escaparHtmlTexto(r.placa || '-')
      }</td><td>${escaparHtmlTexto(STATUS_ROTA[r.status].label)}</td><td>${escaparHtmlTexto(formatarMoeda(r.receita))}</td><td>${escaparHtmlTexto(formatarMoeda(gasto))}</td></tr>`;
    })
    .join('');
  const linhasRanking = rel.ranking
    .map((v, i) => `<tr><td>${escaparHtmlTexto(i + 1)}º</td><td>${escaparHtmlTexto(v.modelo)}</td><td>${escaparHtmlTexto(v.placa)}</td><td>${escaparHtmlTexto(formatarMoeda(v.custoKm))} / km</td></tr>`)
    .join('');

  return `
  <html><head><meta charset="utf-8" />
  <style>
    body { font-family: Roboto, sans-serif; color: #121212; padding: 24px; }
    h1 { color: #3B56FF; margin-bottom: 4px; }
    .sub { color: #666; margin-top: 0; }
    .cards { display: flex; gap: 12px; margin: 16px 0; }
    .card { flex: 1; border: 1px solid #ddd; border-radius: 8px; padding: 10px; }
    .card b { display: block; font-size: 18px; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
    th { background: #3B56FF; color: #fff; text-align: left; padding: 6px; }
    td { border-bottom: 1px solid #eee; padding: 6px; }
  </style></head>
  <body>
    <h1>FrotiX · Relatório</h1>
    <p class="sub">${escaparHtmlTexto(periodoLabel)} · gerado em ${escaparHtmlTexto(new Date().toLocaleString('pt-BR'))}</p>
    <h2>Financeiro</h2>
    <div class="cards">
      <div class="card">Receita<b>${escaparHtmlTexto(formatarMoeda(rel.receita))}</b></div>
      <div class="card">Despesas<b>${escaparHtmlTexto(formatarMoeda(rel.despesas))}</b></div>
      <div class="card">Saldo líquido<b>${escaparHtmlTexto(formatarMoeda(rel.saldo))}</b></div>
      <div class="card">Margem<b>${escaparHtmlTexto(rel.margem)}%</b></div>
    </div>
    <p>Despesas lançadas: ${escaparHtmlTexto(formatarMoeda(rel.despesasViagem))} · Manutenção: ${escaparHtmlTexto(formatarMoeda(rel.custoManutencao))}</p>
    <h2>Operacional</h2>
    <div class="cards">
      <div class="card">Km rodados<b>${escaparHtmlTexto(formatarKm(rel.kmRodados))}</b></div>
      <div class="card">Custo por km<b>${escaparHtmlTexto(formatarMoeda(rel.custoKm))}</b></div>
      <div class="card">Rotas<b>${escaparHtmlTexto(rel.rotasPeriodo.length)}</b></div>
    </div>
    <h3>Rotas</h3>
    <table><tr><th>Data</th><th>Rota</th><th>Placa</th><th>Status</th><th>Receita</th><th>Despesas</th></tr>${linhasRotas}</table>
    <h3>Ranking de eficiência (custo por km)</h3>
    <table><tr><th>#</th><th>Modelo</th><th>Placa</th><th>Custo</th></tr>${linhasRanking}</table>
  </body></html>`;
}

function gerarCsv(rel, periodoLabel) {
  const numero = (v) => ({
    valor: Number(v).toFixed(2).replace('.', ','),
    tipo: 'numero',
  });
  const valorNumerico = (valor) => ({ valor, tipo: 'numero' });
  const linhas = [
    ['Relatório FrotiX', periodoLabel],
    [],
    ['Resumo'],
    ['Receita', numero(rel.receita)],
    ['Despesas lançadas', numero(rel.despesasViagem)],
    ['Manutenção', numero(rel.custoManutencao)],
    ['Saldo líquido', numero(rel.saldo)],
    ['Margem (%)', valorNumerico(rel.margem)],
    ['Km rodados', valorNumerico(rel.kmRodados)],
    ['Custo por km', numero(rel.custoKm)],
    [],
    ['Data', 'Origem', 'Destino', 'Placa', 'Motorista', 'Status', 'Receita', 'Despesas'],
    ...rel.rotasPeriodo.map((r) => [
      r.dataInicial || '',
      r.origem,
      r.destino,
      r.placa || '',
      r.motorista,
      STATUS_ROTA[r.status].label,
      numero(r.receita),
      numero(r.despesas.reduce((s, d) => s + d.valor, 0)),
    ]),
  ];
  const escapar = (celula) => {
    const numerica = celula && typeof celula === 'object' && celula.tipo === 'numero';
    const valor = numerica ? celula.valor : celula;
    const texto = String(valor ?? '');
    const protegido = !numerica && PREFIXO_FORMULA_CSV.test(texto) ? `'${texto}` : texto;
    return /[;"\r\n]/.test(protegido) ? `"${protegido.replace(/"/g, '""')}"` : protegido;
  };
  return '﻿' + linhas.map((linha) => linha.map(escapar).join(';')).join('\n');
}

export { gerarCsv, gerarHtml };
