import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mediaDiaADia, estimativaMensal, projecao, faturaDoMes, limiteCartao,
  proximosVencimentos, gastosPorCategoria, recentes,
} from '../js/projecao.js';
import { somarDias } from '../js/datas.js';
import { validarDados, dadosPadrao } from '../js/dados.js';

function base(extra = {}) {
  return {
    versao: 1,
    saldoInicial: null,
    cartao: { diaVencimento: 10, limite: null },
    categorias: [
      { id: 'mercado', nome: 'Mercado', tipo: 'gasto', limite: null },
      { id: 'moradia', nome: 'Moradia', tipo: 'gasto', limite: null },
      { id: 'compras', nome: 'Compras', tipo: 'gasto', limite: null },
      { id: 'salario', nome: 'Salário', tipo: 'entrada', limite: null },
    ],
    lancamentos: [],
    comprasCartao: [],
    fixas: [],
    estimativa: { modo: 'auto', valor: null },
    ultimoBackup: null,
    ...extra,
  };
}

let seq = 0;
const lanc = (tipo, valor, data, categoriaId = tipo === 'gasto' ? 'mercado' : 'salario', descricao = '') =>
  ({ id: `l${++seq}`, tipo, valor, data, categoriaId, descricao });
const fixa = (tipo, valor, dia, inicio, categoriaId = tipo === 'gasto' ? 'moradia' : 'salario') =>
  ({ id: `f${++seq}`, tipo, descricao: 'Fixa', valor, categoriaId, dia, inicio, fim: null });
const compra = (valorTotal, parcelas, primeiraParcela, forma = 'cartao', dia = null) =>
  ({ id: `c${++seq}`, valorTotal, parcelas, primeiraParcela, dataCompra: '2026-11-02', categoriaId: 'compras', descricao: '', forma, dia });

const HOJE = '2026-12-09';

test('somarDias vira mês e ano', () => {
  assert.equal(somarDias('2026-12-29', 6), '2027-01-04');
  assert.equal(somarDias('2028-02-28', 1), '2028-02-29');
  assert.equal(somarDias('2027-03-01', -1), '2027-02-28');
});

test('média do dia a dia: só meses completos, a partir do primeiro lançamento, até 3', () => {
  const d = base({
    lancamentos: [
      lanc('gasto', 30000, '2026-08-15'), // fora: antes dos 3 meses
      lanc('gasto', 90000, '2026-09-10'),
      lanc('gasto', 60000, '2026-10-10'),
      lanc('gasto', 120000, '2026-11-10'),
      lanc('entrada', 500000, '2026-11-05'), // entrada não conta
      lanc('gasto', 99999, '2026-12-01'), // mês atual não conta
    ],
  });
  assert.deepEqual(mediaDiaADia(d, HOJE), { valor: 90000, meses: ['2026-09', '2026-10', '2026-11'] });
});

test('média com menos de 3 meses de uso divide só pelos meses que existem', () => {
  const d = base({ lancamentos: [lanc('gasto', 50000, '2026-11-20')] });
  assert.deepEqual(mediaDiaADia(d, HOJE), { valor: 50000, meses: ['2026-11'] });
});

test('sem mês completo de uso não há média', () => {
  assert.equal(mediaDiaADia(base(), HOJE), null);
  assert.equal(mediaDiaADia(base({ lancamentos: [lanc('gasto', 100, '2026-12-02')] }), HOJE), null);
  const e = estimativaMensal(base(), HOJE);
  assert.equal(e.valor, 0);
  assert.equal(e.semHistorico, true);
});

test('estimativa fixa ou desligada', () => {
  assert.equal(estimativaMensal(base({ estimativa: { modo: 'fixo', valor: 110000 } }), HOJE).valor, 110000);
  assert.equal(estimativaMensal(base({ estimativa: { modo: 'nenhum', valor: null } }), HOJE).valor, 0);
});

test('sobra do mês: entradas − fixas − cartão − outras parcelas − lançados − estimativa restante', () => {
  const d = base({
    estimativa: { modo: 'fixo', valor: 110000 },
    fixas: [fixa('entrada', 520000, 5, '2026-12'), fixa('gasto', 200000, 10, '2026-12')],
    comprasCartao: [compra(337920, 3, '2027-01'), compra(150000, 6, '2026-12', 'outro', 15)],
    lancamentos: [lanc('gasto', 40000, '2027-01-03')],
  });
  const [dez, jan] = projecao(d, HOJE, 2);
  assert.equal(jan.entradas, 520000);
  assert.equal(jan.fixas, 200000);
  assert.equal(jan.cartao, 112640);
  assert.equal(jan.outrasParcelas, 25000);
  assert.equal(jan.lancados, 40000);
  assert.equal(jan.estimado, 70000); // 1.100 estimados − 400 já lançados
  assert.equal(jan.sobra, 520000 - 200000 - 112640 - 25000 - 40000 - 70000);
  assert.equal(dez.cartao, 0);
  assert.equal(dez.estimado, 110000);
});

test('estimativa nunca fica negativa quando já se lançou mais que o estimado', () => {
  const d = base({ estimativa: { modo: 'fixo', valor: 10000 }, lancamentos: [lanc('gasto', 50000, '2026-12-02')] });
  assert.equal(projecao(d, HOJE, 1)[0].estimado, 0);
});

test('saldo previsto desconta as estimativas acumuladas mês a mês', () => {
  const d = base({
    saldoInicial: { valor: 100000, data: '2026-12-01' },
    estimativa: { modo: 'fixo', valor: 30000 },
  });
  const p = projecao(d, HOJE, 3);
  assert.deepEqual(p.map((m) => m.saldoPrevisto), [70000, 40000, 10000]);
});

test('fatura do mês só tem parcelas do cartão', () => {
  const d = base({ comprasCartao: [compra(30000, 3, '2027-01'), compra(60000, 2, '2027-01', 'outro', 20)] });
  const f = faturaDoMes(d, '2027-01');
  assert.equal(f.total, 10000);
  assert.equal(f.itens.length, 1);
  assert.equal(f.itens[0].data, '2027-01-10');
});

test('limite do cartão conta parcelas que vencem de hoje em diante', () => {
  const d = base({
    cartao: { diaVencimento: 10, limite: 500000 },
    comprasCartao: [compra(30000, 3, '2026-11'), compra(60000, 2, '2026-12', 'outro', 20)],
  });
  // parcelas no cartão: 10/11 (já passou), 10/12 e 10/01 (faltam)
  assert.deepEqual(limiteCartao(d, HOJE), { usado: 20000, limite: 500000, disponivel: 480000 });
  assert.equal(limiteCartao(base(), HOJE).disponivel, null);
});

test('próximos vencimentos: fixas, parcelas e a fatura agrupada, em 7 dias', () => {
  const d = base({
    fixas: [fixa('gasto', 150000, 10, '2026-12'), fixa('entrada', 500000, 12, '2026-12'), fixa('gasto', 9000, 20, '2026-12')],
    comprasCartao: [compra(30000, 3, '2026-12'), compra(9000, 1, '2026-12'), compra(60000, 6, '2026-12', 'outro', 13)],
    lancamentos: [lanc('gasto', 5000, '2026-12-11')],
  });
  const v = proximosVencimentos(d, HOJE);
  assert.deepEqual(v.map((x) => [x.tipo, x.data, x.valor]), [
    ['fixa', '2026-12-10', 150000],
    ['fatura', '2026-12-10', 19000],
    ['parcela', '2026-12-13', 10000],
  ]);
  assert.equal(v[1].itens.length, 2);
});

test('gastos por categoria somam todas as origens e vêm do maior para o menor', () => {
  const d = base({
    fixas: [fixa('gasto', 150000, 10, '2026-12')],
    lancamentos: [lanc('gasto', 20000, '2026-12-02'), lanc('gasto', 30000, '2026-12-03'), lanc('entrada', 1, '2026-12-03')],
  });
  assert.deepEqual(gastosPorCategoria(d, '2026-12'), [
    { categoriaId: 'moradia', valor: 150000 }, { categoriaId: 'mercado', valor: 50000 },
  ]);
});

test('recentes: mais novos primeiro, sem repetir categoria + descrição', () => {
  const d = base({
    lancamentos: [
      lanc('gasto', 15000, '2026-12-01', 'mercado', 'Mercado'),
      lanc('gasto', 2300, '2026-12-05', 'compras', 'Uber'),
      lanc('gasto', 18000, '2026-12-08', 'mercado', 'mercado'),
      lanc('entrada', 1000, '2026-12-08'),
    ],
  });
  assert.deepEqual(recentes(d, 'gasto').map((r) => [r.descricao, r.valor]), [['mercado', 18000], ['Uber', 2300]]);
});

test('dados antigos (sem limite do cartão e sem estimativa) continuam válidos', () => {
  const antigo = dadosPadrao();
  delete antigo.estimativa;
  delete antigo.cartao.limite;
  const r = validarDados(antigo);
  assert.equal(r.ok, true);
  assert.deepEqual(r.dados, dadosPadrao());
});

test('estimativa e limite inválidos são recusados', () => {
  const d1 = dadosPadrao();
  d1.estimativa = { modo: 'fixo', valor: 0 };
  assert.equal(validarDados(d1).ok, false);
  const d2 = dadosPadrao();
  d2.estimativa = { modo: 'outro' };
  assert.equal(validarDados(d2).ok, false);
  const d3 = dadosPadrao();
  d3.cartao.limite = -5;
  assert.equal(validarDados(d3).ok, false);
});
