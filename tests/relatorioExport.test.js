import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gerarCsv, gerarHtml } from '../src/services/relatorioExport.js';

function criarRelatorio(overrides = {}) {
  return {
    rotasPeriodo: [],
    ranking: [],
    receita: 0,
    despesasViagem: 0,
    custoManutencao: 0,
    despesas: 0,
    saldo: 0,
    margem: 0,
    kmRodados: 0,
    custoKm: 0,
    ...overrides,
  };
}

function criarRota(overrides = {}) {
  return {
    dataInicial: '01/01/2026',
    origem: 'Origem',
    destino: 'Destino',
    placa: 'ABC-1234',
    motorista: 'Motorista',
    status: 'agendada',
    receita: 100,
    despesas: [],
    ...overrides,
  };
}

test('neutraliza células textuais iniciadas por marcadores de fórmula', () => {
  for (const origem of ['=1+1', '+1+1', '-1+1', '@SUM(A1)']) {
    const csv = gerarCsv(criarRelatorio({
      rotasPeriodo: [criarRota({ origem })],
    }), 'Últimos 30 dias');

    assert.ok(csv.includes(`;'${origem};`), origem);
  }
});

test('neutraliza marcadores de fórmula precedidos por espaços ou controles', () => {
  for (const origem of [' =1+1', '\t=1+1', '\r=1+1', '\0=1+1', '\u200B=1+1', '\u202E@SUM(A1)', '\uFEFF=1+1']) {
    const csv = gerarCsv(criarRelatorio({
      rotasPeriodo: [criarRota({ origem })],
    }), 'Últimos 30 dias');

    assert.ok(csv.includes(`'${origem}`), JSON.stringify(origem));
  }
});

test('mantém células numéricas negativas sem prefixo textual', () => {
  const csv = gerarCsv(criarRelatorio({
    receita: -12.5,
    margem: -5,
    rotasPeriodo: [criarRota({ receita: -12.5 })],
  }), 'Últimos 30 dias');

  assert.ok(csv.includes('Receita;-12,50'));
  assert.ok(csv.includes('Margem (%);-5'));
  assert.ok(csv.includes(';-12,50;'));
});

test('preserva quoting de delimitadores, aspas e quebras de linha no CSV', () => {
  const origem = 'Rua; "Norte"\r\nCentro';
  const csv = gerarCsv(criarRelatorio({
    rotasPeriodo: [criarRota({ origem })],
  }), 'Últimos 30 dias');

  assert.ok(csv.includes(';"Rua; ""Norte""\r\nCentro";'));
  assert.ok(csv.startsWith('\uFEFF'));
});

test('escapa valores dinâmicos no HTML do PDF para exibição literal', () => {
  const relatorio = criarRelatorio({
    rotasPeriodo: [criarRota({
      origem: '<b>Origem</b> & "Norte" \'A\'',
      destino: 'Destino > <img src=x>',
      placa: '<i>ABC</i>',
    })],
    ranking: [{ modelo: '<em>Modelo</em>', placa: '"ABC"', custoKm: 2 }],
  });
  const html = gerarHtml(relatorio, '<strong>Período</strong>');

  assert.ok(html.includes('&lt;b&gt;Origem&lt;/b&gt; &amp; &quot;Norte&quot; &#39;A&#39;'));
  assert.ok(html.includes('Destino &gt; &lt;img src=x&gt;'));
  assert.ok(html.includes('&lt;i&gt;ABC&lt;/i&gt;'));
  assert.ok(html.includes('&lt;em&gt;Modelo&lt;/em&gt;'));
  assert.ok(html.includes('&lt;strong&gt;Período&lt;/strong&gt;'));
  assert.ok(!html.includes('<b>Origem</b>'));
  assert.ok(!html.includes('<img src=x>'));
});
