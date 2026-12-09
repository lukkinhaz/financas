import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dadosPadrao, validarDados } from '../js/dados.js';
import {
  sugerirCategoria, prepararImportacao, aplicarImportacao, buscarDesde, transacaoValida,
  normalizarDescricao, mesFaturaDe, semMarcaDeParcela,
} from '../js/banco.js';

let seq = 0;
const novoId = () => `id-${++seq}`;

function tx(extra = {}) {
  return {
    id: `p-${++seq}`, conta: 'conta', contaNome: 'Conta', data: '2026-12-05', descricao: 'Compra',
    valor: 1000, tipo: 'gasto', categoriaBanco: null, pendente: false, ...extra,
  };
}

function cartao(extra = {}, c = {}) {
  return tx({
    conta: 'cartao', contaNome: 'Cartão',
    cartao: { mesFatura: '2027-01', parcela: 1, totalParcelas: 1, valorTotal: null, dataCompra: null, idCompra: null, ...c },
    ...extra,
  });
}

test('normaliza descrição tirando acento, "parc 02/10" e pontuação', () => {
  assert.equal(normalizarDescricao('MAGAZINE LUIZA PARC 02/10'), 'magazine luiza');
  assert.equal(normalizarDescricao('Farmácia São João - 3/5'), 'farmacia sao joao');
});

test('tira a marca de parcela do nome da compra', () => {
  assert.equal(semMarcaDeParcela('LOJA EXEMPLO PARC 03/10'), 'LOJA EXEMPLO');
  assert.equal(semMarcaDeParcela('Loja Y 3/10'), 'Loja Y');
  assert.equal(semMarcaDeParcela('MAGALU - Parcela 2 de 12'), 'MAGALU');
  assert.equal(semMarcaDeParcela('PARC 01/02'), 'PARC 01/02', 'não deixa o nome vazio');
  assert.equal(semMarcaDeParcela('Cinema 24/7 Bar'), 'Cinema 24/7 Bar');
});

test('sugere a categoria já usada para a mesma descrição antes das palavras-chave', () => {
  const d = dadosPadrao();
  d.lancamentos.push({ id: 'a', tipo: 'gasto', valor: 500, data: '2026-11-01', categoriaId: 'lazer', descricao: 'Padaria Pão Bom' });
  assert.equal(sugerirCategoria(d, tx({ descricao: 'PADARIA PAO BOM' })), 'lazer');
  assert.equal(sugerirCategoria(d, tx({ descricao: 'Padaria Central' })), 'mercado');
  assert.equal(sugerirCategoria(d, tx({ descricao: 'UBER *TRIP' })), 'transporte');
  assert.equal(sugerirCategoria(d, tx({ descricao: 'XPTO', categoriaBanco: 'Pharmacy' })), 'saude');
  assert.equal(sugerirCategoria(d, tx({ descricao: 'XPTO' })), 'outros-gasto');
  assert.equal(sugerirCategoria(d, tx({ descricao: 'PAGAMENTO SALARIO', tipo: 'entrada' })), 'salario');
  assert.equal(sugerirCategoria(d, tx({ descricao: 'PIX recebido', tipo: 'entrada' })), 'outros-entrada');
  assert.equal(sugerirCategoria(d, tx({ descricao: 'XPTO', categoriaBanco: 'Digital services' })), 'lazer');
  assert.equal(sugerirCategoria(d, tx({ descricao: 'XPTO', categoriaBanco: 'Kids and toys' })), 'compras');
  assert.equal(sugerirCategoria(d, tx({ descricao: 'XPTO', categoriaBanco: 'Cashback', tipo: 'entrada' })), 'extra');
});

test('recusa transação mal formada vinda da rede', () => {
  assert.ok(transacaoValida(tx()));
  assert.ok(!transacaoValida(tx({ valor: -5 })));
  assert.ok(!transacaoValida(tx({ valor: 10.5 })));
  assert.ok(!transacaoValida(tx({ data: '2026-02-30' })));
  assert.ok(!transacaoValida(tx({ tipo: 'outro' })));
  assert.ok(!transacaoValida(cartao({}, { parcela: 3, totalParcelas: 2 })));
  assert.ok(!transacaoValida(cartao({}, { mesFatura: '2027-13' })));
  assert.ok(transacaoValida(cartao({}, { mesFatura: null })));
});

test('desmarca pendentes, pagamento de fatura, crédito no cartão e transferência entre contas', () => {
  const d = dadosPadrao();
  const lista = prepararImportacao(d, [
    tx({ descricao: 'Mercado', data: '2026-12-01' }),
    tx({ descricao: 'Mercado', pendente: true, data: '2026-12-02' }),
    tx({ descricao: 'PAGAMENTO DE FATURA', data: '2026-12-03' }),
    cartao({ tipo: 'entrada', descricao: 'Pagamento recebido', data: '2026-12-04' }),
    tx({ descricao: 'TED', categoriaBanco: 'Same person transfer', data: '2026-12-05' }),
  ]);
  assert.deepEqual(lista.map((r) => r.incluir), [false, false, false, false, true]);
  assert.match(lista[4].transacao.descricao, /Mercado/);
  assert.ok(lista[3].pendente);
});

test('desmarca o que parece conta fixa já cadastrada', () => {
  const d = dadosPadrao();
  d.fixas.push({ id: 'f', tipo: 'gasto', descricao: 'Aluguel', valor: 150000, categoriaId: 'moradia', dia: 5, inicio: '2026-01', fim: null });
  const [r] = prepararImportacao(d, [tx({ valor: 150000, data: '2026-12-06', descricao: 'PIX JOAO' })]);
  assert.equal(r.incluir, false);
  assert.match(r.motivo, /Aluguel/);
  const [r2] = prepararImportacao(d, [tx({ valor: 90000, data: '2026-12-06' })]);
  assert.equal(r2.incluir, true);
});

test('desmarca o que parece já lançado à mão, casando cada lançamento uma vez só', () => {
  const d = dadosPadrao();
  d.lancamentos.push({ id: 'm', tipo: 'gasto', valor: 2590, data: '2026-12-04', categoriaId: 'mercado', descricao: '' });
  d.lancamentos.push({ id: 'i', tipo: 'gasto', valor: 777, data: '2026-12-04', categoriaId: 'mercado', descricao: '', importado: true });
  const lista = prepararImportacao(d, [
    tx({ valor: 2590, data: '2026-12-05' }),
    tx({ valor: 2590, data: '2026-12-06' }),
    tx({ valor: 777, data: '2026-12-05' }),
  ]);
  const porValorEData = (v, data) => lista.find((r) => r.transacao.valor === v && r.transacao.data === data);
  assert.equal(porValorEData(2590, '2026-12-05').incluir, false);
  assert.match(porValorEData(2590, '2026-12-05').motivo, /04\/12/);
  assert.equal(porValorEData(2590, '2026-12-06').incluir, true);
  assert.equal(porValorEData(777, '2026-12-05').incluir, true, 'o que veio do banco não conta como lançado à mão');
});

test('não repete o que já foi importado ou descartado, nem parcelas de compra já existente', () => {
  const d = dadosPadrao();
  const a = tx();
  const parcela = cartao({ descricao: 'LOJA X 02/10', valor: 5000 },
    { parcela: 2, totalParcelas: 10, idCompra: 'c1', mesFatura: '2027-01' });
  d.banco = { importados: [a.id], compras: [], ultimaBusca: null };
  assert.equal(prepararImportacao(d, [a, parcela]).length, 1);

  d.comprasCartao.push({ id: 'x', valorTotal: 50000, parcelas: 10, primeiraParcela: '2026-12', dataCompra: '2026-11-20', categoriaId: 'compras', descricao: 'Loja X', forma: 'cartao', dia: null });
  assert.equal(prepararImportacao(d, [parcela]).length, 0, 'a compra já está no app (lançada à mão)');

  d.comprasCartao = [];
  d.banco.compras = ['c1'];
  assert.equal(prepararImportacao(d, [parcela]).length, 0, 'a compra já foi importada antes');
});

test('duas parcelas da mesma compra na mesma busca viram um item só', () => {
  const d = dadosPadrao();
  const p1 = cartao({ data: '2026-11-10' }, { parcela: 1, totalParcelas: 3, idCompra: 'c9', mesFatura: '2026-12' });
  const p2 = cartao({ data: '2026-12-10' }, { parcela: 2, totalParcelas: 3, idCompra: 'c9', mesFatura: '2027-01' });
  assert.equal(prepararImportacao(d, [p2, p1]).length, 1);
});

test('mês da fatura: o do banco, ou o próximo vencimento do cartão a partir da data', () => {
  const d = dadosPadrao();
  d.cartao.diaVencimento = 10;
  assert.equal(mesFaturaDe(d, cartao({ data: '2026-12-05' }, { mesFatura: '2027-01' })), '2027-01');
  assert.equal(mesFaturaDe(d, cartao({ data: '2026-12-05' }, { mesFatura: null })), '2026-12');
  assert.equal(mesFaturaDe(d, cartao({ data: '2026-12-15' }, { mesFatura: null })), '2027-01');
});

test('aplica: lançamentos na conta, compras no cartão com todas as parcelas; dados continuam válidos', () => {
  const d = dadosPadrao();
  const lista = prepararImportacao(d, [
    tx({ descricao: 'Mercado Dia', valor: 4590, data: '2026-12-01' }),
    tx({ descricao: 'Salário', valor: 500000, tipo: 'entrada', data: '2026-12-05' }),
    cartao({ descricao: 'Loja Y 3/10', valor: 10000, data: '2026-12-02' },
      { parcela: 3, totalParcelas: 10, idCompra: 'cY', mesFatura: '2027-01', dataCompra: '2026-10-02', valorTotal: 100000 }),
    cartao({ descricao: 'Cinema', valor: 6000, data: '2026-12-03' }, { mesFatura: '2027-01' }),
    tx({ descricao: 'Algo', pendente: true, data: '2026-12-06' }),
    tx({ descricao: 'Desmarcado', data: '2026-12-07' }),
  ]);
  lista.find((r) => r.transacao.descricao === 'Desmarcado').incluir = false;
  const n = aplicarImportacao(d, lista, novoId, '2026-12-09T12:00:00.000Z');

  assert.equal(n, 4);
  assert.equal(d.lancamentos.length, 2);
  assert.ok(d.lancamentos.every((l) => l.importado === true));
  const loja = d.comprasCartao.find((c) => c.descricao === 'Loja Y');
  assert.deepEqual([loja.parcelas, loja.valorTotal, loja.primeiraParcela, loja.dataCompra], [10, 100000, '2026-11', '2026-10-02']);
  const cinema = d.comprasCartao.find((c) => c.descricao === 'Cinema');
  assert.deepEqual([cinema.parcelas, cinema.valorTotal, cinema.primeiraParcela], [1, 6000, '2027-01']);

  // pendente não é guardado (volta quando confirmar); desmarcado é guardado (não volta)
  assert.equal(d.banco.importados.length, 5);
  assert.deepEqual(d.banco.compras, ['cY']);
  assert.equal(d.banco.ultimaBusca, '2026-12-09T12:00:00.000Z');

  const r = validarDados(JSON.parse(JSON.stringify(d)));
  assert.ok(r.ok, r.erro);
  assert.equal(r.dados.lancamentos[0].importado, true);
  assert.equal(r.dados.comprasCartao[0].importado, true);
  assert.equal(prepararImportacao(r.dados, lista.map((x) => x.transacao)).length, 1, 'só a pendente volta');
});

test('item marcado com categoria inexistente não entra', () => {
  const d = dadosPadrao();
  const lista = prepararImportacao(d, [tx()]);
  lista[0].categoriaId = 'nao-existe';
  assert.equal(aplicarImportacao(d, lista, novoId, '2026-12-09T12:00:00.000Z'), 0);
});

test('busca desde 7 dias antes da última busca, ou 30 dias na primeira vez', () => {
  const d = dadosPadrao();
  assert.equal(buscarDesde(d, '2026-12-09'), '2026-11-09');
  d.banco.ultimaBusca = '2026-12-01T10:00:00.000Z';
  assert.equal(buscarDesde(d, '2026-12-09'), '2026-11-24');
});

test('validação: dados antigos sem "banco" continuam válidos; banco mal formado é recusado', () => {
  const antigo = dadosPadrao();
  delete antigo.banco;
  const r = validarDados(antigo);
  assert.ok(r.ok);
  assert.deepEqual(r.dados.banco, { importados: [], compras: [], ultimaBusca: null });

  const ruim = dadosPadrao();
  ruim.banco = { importados: [1], compras: [], ultimaBusca: null };
  assert.equal(validarDados(ruim).ok, false);
  ruim.banco = { importados: [], compras: [], ultimaBusca: 'ontem' };
  assert.equal(validarDados(ruim).ok, false);
});
