import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  movimentos, valorParcelas, saldoEm, resumoMes,
  previsao, situacaoLimite, usoLimites,
} from '../js/calculos.js';

function base(extra = {}) {
  return {
    versao: 1,
    saldoInicial: null,
    cartao: { diaVencimento: 10 },
    categorias: [
      { id: 'mercado', nome: 'Mercado', tipo: 'gasto', limite: null },
      { id: 'moradia', nome: 'Moradia', tipo: 'gasto', limite: null },
      { id: 'compras', nome: 'Compras', tipo: 'gasto', limite: null },
      { id: 'salario', nome: 'Salário', tipo: 'entrada', limite: null },
    ],
    lancamentos: [],
    comprasCartao: [],
    fixas: [],
    ultimoBackup: null,
    ...extra,
  };
}

let seq = 0;
const lanc = (tipo, valor, data, categoriaId = tipo === 'gasto' ? 'mercado' : 'salario') =>
  ({ id: `l${++seq}`, tipo, valor, data, categoriaId, descricao: '' });
const fixa = (tipo, valor, dia, inicio, fim = null, categoriaId = tipo === 'gasto' ? 'moradia' : 'salario') =>
  ({ id: `f${++seq}`, tipo, descricao: 'Fixa', valor, categoriaId, dia, inicio, fim });
const compra = (valorTotal, parcelas, primeiraParcela, categoriaId = 'compras') =>
  ({ id: `c${++seq}`, valorTotal, parcelas, primeiraParcela, dataCompra: '2026-12-02', categoriaId, descricao: '' });

const datas = (movs) => movs.map((m) => m.data);

test('1. lançamentos fora do intervalo ficam de fora', () => {
  const d = base({ lancamentos: [lanc('gasto', 100, '2026-11-30'), lanc('gasto', 200, '2026-12-01'), lanc('gasto', 300, '2027-01-01')] });
  const movs = movimentos(d, '2026-12-01', '2026-12-31');
  assert.equal(movs.length, 1);
  assert.equal(movs[0].data, '2026-12-01');
  assert.equal(movs[0].valor, 200);
  assert.equal(movs[0].origem, 'lancamento');
});

test('2. conta fixa no dia 31 usa o último dia do mês e respeita início e fim', () => {
  const d = base({ fixas: [fixa('gasto', 1000, 31, '2026-01', '2026-04')] });
  assert.deepEqual(datas(movimentos(d, '2026-01-01', '2026-12-31')),
    ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
});

test('3. conta fixa sem fim vai até o fim do intervalo', () => {
  const d = base({ fixas: [fixa('entrada', 1000, 5, '2026-11')] });
  const movs = movimentos(d, '2026-12-01', '2027-02-28');
  assert.deepEqual(datas(movs), ['2026-12-05', '2027-01-05', '2027-02-05']);
  assert.equal(movs[0].origem, 'fixa');
  assert.equal(movs[0].tipo, 'entrada');
});

test('4. conta fixa respeita o início do intervalo no meio do mês', () => {
  const d = base({ fixas: [fixa('gasto', 1000, 5, '2026-11')] });
  assert.deepEqual(datas(movimentos(d, '2026-12-10', '2027-01-31')), ['2027-01-05']);
});

test('5. compra parcelada: centavos na última parcela e data no vencimento', () => {
  const d = base({ comprasCartao: [compra(10000, 3, '2027-01')] });
  const movs = movimentos(d, '2026-01-01', '2027-12-31');
  assert.deepEqual(movs.map((m) => m.valor), [3333, 3333, 3334]);
  assert.deepEqual(datas(movs), ['2027-01-10', '2027-02-10', '2027-03-10']);
  assert.deepEqual(movs.map((m) => m.parcela), [1, 2, 3]);
  assert.ok(movs.every((m) => m.totalParcelas === 3 && m.origem === 'parcela' && m.tipo === 'gasto'));
});

test('6. vencimento no dia 31 cai no último dia de meses curtos', () => {
  const d = base({ cartao: { diaVencimento: 31 }, comprasCartao: [compra(2000, 2, '2027-02')] });
  assert.deepEqual(datas(movimentos(d, '2026-01-01', '2027-12-31')), ['2027-02-28', '2027-03-31']);
});

test('7. valorParcelas', () => {
  assert.deepEqual(valorParcelas(60000, 3), [20000, 20000, 20000]);
  assert.deepEqual(valorParcelas(100, 3), [33, 33, 34]);
  assert.deepEqual(valorParcelas(5, 1), [5]);
});

test('8. saldo sem saldo inicial soma tudo até a data', () => {
  const d = base({ lancamentos: [lanc('entrada', 100000, '2026-11-01'), lanc('gasto', 30000, '2026-12-01'), lanc('gasto', 5000, '2026-12-20')] });
  assert.equal(saldoEm(d, '2026-12-10'), 70000);
});

test('9. saldo inicial conta movimentos do próprio dia e ignora os anteriores', () => {
  const d = base({
    saldoInicial: { valor: 50000, data: '2026-12-01' },
    lancamentos: [lanc('gasto', 1000, '2026-11-30'), lanc('gasto', 2000, '2026-12-01'), lanc('entrada', 3000, '2026-12-05')],
  });
  assert.equal(saldoEm(d, '2026-12-05'), 51000);
  assert.equal(saldoEm(d, '2026-12-04'), 48000);
});

function cenarioPrevisao() {
  return base({
    saldoInicial: { valor: 100000, data: '2026-12-01' },
    fixas: [fixa('entrada', 500000, 5, '2026-12'), fixa('gasto', 150000, 10, '2026-12')],
    comprasCartao: [compra(60000, 3, '2027-01')],
  });
}

test('10. previsão com fixas e parcelas', () => {
  const p = previsao(cenarioPrevisao(), '2026-12', 3);
  assert.deepEqual(p.map(({ mes, entradas, saidas, saldoFim }) => ({ mes, entradas, saidas, saldoFim })), [
    { mes: '2026-12', entradas: 500000, saidas: 150000, saldoFim: 450000 },
    { mes: '2027-01', entradas: 500000, saidas: 170000, saldoFim: 780000 },
    { mes: '2027-02', entradas: 500000, saidas: 170000, saldoFim: 1110000 },
  ]);
  assert.equal(p[1].movimentos.length, 3);
});

test('11. previsão padrão tem 12 meses', () => {
  const p = previsao(cenarioPrevisao(), '2026-12');
  assert.equal(p.length, 12);
  assert.equal(p[11].mes, '2027-11');
});

test('12. previsão ignora o que vem antes do saldo inicial no mesmo mês', () => {
  const d = base({
    saldoInicial: { valor: 0, data: '2026-12-15' },
    lancamentos: [lanc('gasto', 1000, '2026-12-10'), lanc('gasto', 2000, '2026-12-20')],
  });
  const [dez] = previsao(d, '2026-12', 1);
  assert.equal(dez.saidas, 2000);
  assert.equal(dez.saldoFim, -2000);
});

test('13. situacaoLimite', () => {
  assert.equal(situacaoLimite(7900, 10000), 'ok');
  assert.equal(situacaoLimite(8000, 10000), 'alerta');
  assert.equal(situacaoLimite(10000, 10000), 'alerta');
  assert.equal(situacaoLimite(10100, 10000), 'estourado');
});

test('14. usoLimites soma lançamentos e parcelas do mês, sem corte do saldo inicial', () => {
  const d = base({
    saldoInicial: { valor: 0, data: '2026-12-15' },
    lancamentos: [lanc('gasto', 5000, '2026-12-02'), lanc('gasto', 9999, '2027-01-03')],
    comprasCartao: [compra(3000, 1, '2026-12', 'mercado')],
  });
  d.categorias[0].limite = 10000;
  assert.deepEqual(usoLimites(d, '2026-12'), [
    { categoriaId: 'mercado', nome: 'Mercado', uso: 8000, limite: 10000, situacao: 'alerta' },
  ]);
});

test('15. resumoMes soma entradas e saídas do mês', () => {
  const d = base({ lancamentos: [lanc('entrada', 1000, '2026-12-01'), lanc('gasto', 400, '2026-12-31'), lanc('gasto', 50, '2027-01-01')] });
  const r = resumoMes(d, '2026-12');
  assert.equal(r.entradas, 1000);
  assert.equal(r.saidas, 400);
  assert.equal(r.movimentos.length, 2);
});
