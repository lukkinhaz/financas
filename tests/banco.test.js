import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dadosPadrao, validarDados } from '../js/dados.js';
import {
  sugerirCategoria, prepararImportacao, aplicarImportacao, buscarDesde, transacaoValida,
  normalizarDescricao, mesFaturaDe, semMarcaDeParcela, pontuacao, acharDuplicados, juntarPar,
  marcarDiferentes, naoConfirmados, atualizarCartoes, atualizarContas, comparacaoSaldo, acertarSaldo,
  acertarTudo, parcelasEmAberto, recomecarPeloBanco, saldoIgualAoBanco,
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

test('transação que bate com uma conta fixa confirma a fixa (nada novo entra)', () => {
  const d = dadosPadrao();
  d.fixas.push({ id: 'f', tipo: 'gasto', descricao: 'Aluguel', valor: 150000, categoriaId: 'moradia', dia: 5, inicio: '2026-01', fim: null });
  const lista = prepararImportacao(d, [tx({ valor: 150000, data: '2026-12-06', descricao: 'PIX JOAO' })]);
  assert.equal(lista[0].fixa.descricao, 'Aluguel');
  assert.equal(lista[0].incluir, true);
  assert.deepEqual(aplicarImportacao(d, lista, novoId, '2026-12-09T12:00:00.000Z'), { novos: 0, confirmados: 1 });
  assert.equal(d.lancamentos.length, 0);
  assert.equal(prepararImportacao(d, [tx({ valor: 90000, data: '2026-12-06' })])[0].fixa, undefined);
});

test('transação que bate com um lançamento seu confirma o seu: fica sua descrição, valor e data do banco', () => {
  const d = dadosPadrao();
  d.lancamentos.push({ id: 'm', tipo: 'gasto', valor: 5000, data: '2026-12-04', categoriaId: 'lazer', descricao: 'Pizza com a família' });
  d.lancamentos.push({ id: 'i', tipo: 'gasto', valor: 777, data: '2026-12-04', categoriaId: 'mercado', descricao: '', importado: true });
  const lista = prepararImportacao(d, [
    tx({ valor: 4990, data: '2026-12-05', descricao: 'PIZZARIA BELLA' }),
    tx({ valor: 4990, data: '2026-12-06', descricao: 'PIZZARIA BELLA' }),
    tx({ valor: 777, data: '2026-12-05' }),
  ]);
  const de = (v, data) => lista.find((r) => r.transacao.valor === v && r.transacao.data === data);
  assert.equal(de(4990, '2026-12-05').par.id, 'm');
  assert.equal(de(4990, '2026-12-05').categoriaId, 'lazer', 'usa a categoria que você escolheu');
  assert.equal(de(4990, '2026-12-06').par, undefined, 'cada lançamento confirma uma transação só');
  assert.equal(de(777, '2026-12-05').par, undefined, 'o que veio do banco não conta como lançado por você');

  const r = aplicarImportacao(d, lista, novoId, '2026-12-09T12:00:00.000Z');
  assert.deepEqual(r, { novos: 2, confirmados: 1 });
  const m = d.lancamentos.find((l) => l.id === 'm');
  assert.deepEqual([m.valor, m.data, m.descricao, m.categoriaId, m.confirmado, m.importado],
    [4990, '2026-12-05', 'Pizza com a família', 'lazer', true, undefined]);
  assert.equal(d.lancamentos.length, 4);
});

test('desligar o par faz a transação entrar como nova (são coisas diferentes)', () => {
  const d = dadosPadrao();
  d.lancamentos.push({ id: 'm', tipo: 'gasto', valor: 5000, data: '2026-12-04', categoriaId: 'lazer', descricao: 'Pizza' });
  const lista = prepararImportacao(d, [tx({ valor: 5000, data: '2026-12-04' })]);
  lista[0].incluir = false;
  assert.deepEqual(aplicarImportacao(d, lista, novoId, '2026-12-09T12:00:00.000Z'), { novos: 1, confirmados: 0 });
  assert.equal(d.lancamentos.length, 2);
  assert.equal(d.lancamentos.find((l) => l.id === 'm').confirmado, undefined);
});

test('lançamento seu pago no cartão vira a compra do banco (com parcelas e fatura certas)', () => {
  const d = dadosPadrao();
  d.lancamentos.push({ id: 'm', tipo: 'gasto', valor: 12000, data: '2026-12-02', categoriaId: 'compras', descricao: 'Tênis' });
  d.comprasCartao.push({ id: 'c', valorTotal: 60000, parcelas: 6, primeiraParcela: '2026-12', dataCompra: '2026-11-20', categoriaId: 'compras', descricao: 'Celular', forma: 'cartao', dia: null });
  const lista = prepararImportacao(d, [
    cartao({ valor: 11990, data: '2026-12-03', descricao: 'NETSHOES' }, { mesFatura: '2027-01' }),
    cartao({ valor: 10000, data: '2026-12-10', descricao: 'MAGALU PARC 2/6' },
      { parcela: 2, totalParcelas: 6, idCompra: 'cc', mesFatura: '2027-01', dataCompra: '2026-11-21' }),
  ]);
  assert.deepEqual(lista.map((r) => r.par?.id), ['c', 'm']);
  aplicarImportacao(d, lista, novoId, '2026-12-09T12:00:00.000Z');
  assert.equal(d.lancamentos.length, 0);
  const tenis = d.comprasCartao.find((c) => c.id === 'm');
  assert.deepEqual([tenis.valorTotal, tenis.parcelas, tenis.primeiraParcela, tenis.descricao, tenis.confirmado], [11990, 1, '2027-01', 'Tênis', true]);
  const cel = d.comprasCartao.find((c) => c.id === 'c');
  assert.deepEqual([cel.valorTotal, cel.parcelas, cel.primeiraParcela, cel.dataCompra, cel.descricao], [60000, 6, '2026-12', '2026-11-21', 'Celular']);
});

test('não confunde: tipo, parcelas, valor além de 5% ou data além de 5 dias', () => {
  const base = { tipo: 'gasto', valor: 10000, data: '2026-12-10', parcelas: 1, descricao: '' };
  assert.notEqual(pontuacao(base, { ...base, valor: 10400 }), null);
  assert.equal(pontuacao(base, { ...base, valor: 10600 }), null);
  assert.equal(pontuacao(base, { ...base, data: '2026-12-16' }), null);
  assert.equal(pontuacao(base, { ...base, tipo: 'entrada' }), null);
  assert.equal(pontuacao(base, { ...base, parcelas: 2 }), null);
  assert.ok(pontuacao(base, { ...base, descricao: 'Padaria' }) > pontuacao({ ...base, descricao: 'PADARIA X' }, { ...base, descricao: 'Padaria' }));
});

test('conferir: acha duplicados de importações anteriores e junta mantendo o seu lançamento', () => {
  const d = dadosPadrao();
  d.lancamentos.push(
    { id: 'meu', tipo: 'gasto', valor: 5000, data: '2026-12-04', categoriaId: 'lazer', descricao: 'Pizza' },
    { id: 'banco', tipo: 'gasto', valor: 4990, data: '2026-12-05', categoriaId: 'alimentacao-fora', descricao: 'PIZZARIA', importado: true },
    { id: 'aluguel-banco', tipo: 'gasto', valor: 150000, data: '2026-12-05', categoriaId: 'outros-gasto', descricao: 'PIX', importado: true },
    { id: 'sozinho', tipo: 'gasto', valor: 999, data: '2026-12-05', categoriaId: 'mercado', descricao: 'X', importado: true },
  );
  d.fixas.push({ id: 'f', tipo: 'gasto', descricao: 'Aluguel', valor: 150000, categoriaId: 'moradia', dia: 5, inicio: '2026-01', fim: null });
  const pares = acharDuplicados(d);
  assert.deepEqual(pares.map((p) => [p.tipo, p.meu?.obj.id ?? p.fixa.id, p.banco.obj.id]).sort(),
    [['fixa', 'f', 'aluguel-banco'], ['lancamento', 'meu', 'banco']]);

  for (const p of pares) juntarPar(d, p);
  assert.deepEqual(d.lancamentos.map((l) => l.id).sort(), ['meu', 'sozinho']);
  const meu = d.lancamentos.find((l) => l.id === 'meu');
  assert.deepEqual([meu.valor, meu.data, meu.descricao, meu.categoriaId, meu.confirmado, meu.importado],
    [4990, '2026-12-05', 'Pizza', 'lazer', true, undefined]);
  assert.equal(acharDuplicados(d).length, 0);
  assert.ok(validarDados(JSON.parse(JSON.stringify(d))).ok);
});

test('conferir: "são diferentes" não é sugerido de novo', () => {
  const d = dadosPadrao();
  d.lancamentos.push(
    { id: 'a', tipo: 'gasto', valor: 1000, data: '2026-12-04', categoriaId: 'mercado', descricao: '' },
    { id: 'b', tipo: 'gasto', valor: 1000, data: '2026-12-04', categoriaId: 'mercado', descricao: '', importado: true },
  );
  const [par] = acharDuplicados(d);
  marcarDiferentes(d, par);
  assert.equal(acharDuplicados(d).length, 0);
  assert.deepEqual(d.banco.diferentes, ['a|b']);
  assert.ok(validarDados(JSON.parse(JSON.stringify(d))).ok);
});

test('não confirmados: seus lançamentos de 5 a 35 dias atrás que o banco ainda não confirmou', () => {
  const d = dadosPadrao();
  d.lancamentos.push(
    { id: 'velho', tipo: 'gasto', valor: 1000, data: '2026-10-01', categoriaId: 'mercado', descricao: '' },
    { id: 'ok', tipo: 'gasto', valor: 1000, data: '2026-11-20', categoriaId: 'mercado', descricao: '' },
    { id: 'conf', tipo: 'gasto', valor: 1000, data: '2026-11-20', categoriaId: 'mercado', descricao: '', confirmado: true },
    { id: 'recente', tipo: 'gasto', valor: 1000, data: '2026-12-08', categoriaId: 'mercado', descricao: '' },
  );
  assert.deepEqual(naoConfirmados(d, '2026-12-09'), [], 'sem nenhuma busca no banco, não acusa nada');
  d.banco.ultimaBusca = '2026-12-09T10:00:00.000Z';
  assert.deepEqual(naoConfirmados(d, '2026-12-09').map((r) => r.obj.id), ['ok']);

  d.lancamentos.push({ id: 'b-ok', tipo: d.lancamentos.find((x) => x.id === 'ok').tipo, valor: d.lancamentos.find((x) => x.id === 'ok').valor,
    data: d.lancamentos.find((x) => x.id === 'ok').data, categoriaId: d.lancamentos.find((x) => x.id === 'ok').categoriaId, descricao: 'DO BANCO', importado: true });
  assert.deepEqual(naoConfirmados(d, '2026-12-09'), [], 'quem já tem par repetido aparece só em "Repetidos"');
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

  assert.deepEqual(n, { novos: 4, confirmados: 0 });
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
  assert.deepEqual(aplicarImportacao(d, lista, novoId, '2026-12-09T12:00:00.000Z'), { novos: 0, confirmados: 0 });
});

test('limite do cartão vindo do banco: guarda, e com um cartão só ajusta limite e vencimento do app', () => {
  const d = dadosPadrao();
  assert.equal(atualizarCartoes(d, [], 'x'), false);
  assert.equal(atualizarCartoes(d, [{ nome: 'Gold', limite: 'muito' }], 'x'), false, 'formato inválido é ignorado');
  assert.ok(atualizarCartoes(d, [{ nome: 'Gold', limite: 500000, disponivel: 321055, fatura: 46999, vencimento: '2026-12-15' }],
    '2026-12-09T12:00:00.000Z'));
  assert.deepEqual([d.cartao.limite, d.cartao.diaVencimento], [500000, 15]);
  assert.equal(d.banco.cartoes[0].disponivel, 321055);
  const r = validarDados(JSON.parse(JSON.stringify(d)));
  assert.ok(r.ok, r.erro);
  assert.equal(r.dados.banco.cartoesEm, '2026-12-09T12:00:00.000Z');
  const dois = dadosPadrao();
  atualizarCartoes(dois, [{ nome: 'A', limite: 100 }, { nome: 'B', limite: 200 }], 'x');
  assert.equal(dois.cartao.limite, null, 'com dois cartões não mexe no limite do app');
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
  assert.deepEqual(r.dados.banco, { importados: [], compras: [], diferentes: [], ultimaBusca: null, cartoes: [], cartoesEm: null, contas: [], contasEm: null });

  const ruim = dadosPadrao();
  ruim.banco = { importados: [1], compras: [], ultimaBusca: null };
  assert.equal(validarDados(ruim).ok, false);
  ruim.banco = { importados: [], compras: [], ultimaBusca: 'ontem' };
  assert.equal(validarDados(ruim).ok, false);
});

test('compra pendente no cartão entra (marcada) e, quando o banco confirma, é atualizada sem duplicar', () => {
  const d = dadosPadrao();
  const pend = cartao({ id: 'pend-1', descricao: 'PADARIA X', valor: 1890, data: '2026-12-06', pendente: true }, { mesFatura: null });
  const contaPend = tx({ id: 'pend-conta', descricao: 'Pix', pendente: true, data: '2026-12-06' });
  let lista = prepararImportacao(d, [pend, contaPend]);
  const itemCartao = lista.find((r) => r.transacao.id === 'pend-1');
  assert.equal(itemCartao.incluir, true);
  assert.equal(itemCartao.pendente, false, 'compra pendente no cartão pode ser importada');
  assert.equal(lista.find((r) => r.transacao.id === 'pend-conta').pendente, true, 'pendente na conta continua fora');
  lista.find((r) => r.transacao.id === 'pend-1').categoriaId = 'alimentacao-fora';
  assert.deepEqual(aplicarImportacao(d, lista, novoId, '2026-12-07T12:00:00.000Z'), { novos: 1, confirmados: 0 });
  assert.equal(d.comprasCartao.length, 1);
  assert.equal(d.comprasCartao[0].pendente, true);
  const id = d.comprasCartao[0].id;
  assert.ok(validarDados(JSON.parse(JSON.stringify(d))).dados.comprasCartao[0].pendente);

  // O banco confirma com outro id e valor um pouco diferente: atualiza a mesma compra.
  const confirmada = cartao({ id: 'post-1', descricao: 'PADARIA X LTDA', valor: 1900, data: '2026-12-07' }, { mesFatura: '2027-01' });
  lista = prepararImportacao(d, [pend, confirmada]);
  assert.equal(lista.length, 1, 'a pendente já vista não volta');
  assert.equal(lista[0].atualiza, id);
  aplicarImportacao(d, lista, novoId, '2026-12-08T12:00:00.000Z');
  assert.equal(d.comprasCartao.length, 1);
  const c = d.comprasCartao[0];
  assert.deepEqual([c.id, c.valorTotal, c.primeiraParcela, c.categoriaId, c.descricao, c.pendente, c.importado],
    [id, 1900, '2027-01', 'alimentacao-fora', 'PADARIA X', undefined, true]);
});

test('parcela pendente de compra parcelada entra com todas as parcelas e não volta quando confirmar', () => {
  const d = dadosPadrao();
  const p4 = cartao({ id: 'p4', descricao: 'LOJA Z 4/5', valor: 3345, data: '2026-12-03', pendente: true },
    { parcela: 4, totalParcelas: 5, idCompra: 'cZ', dataCompra: '2026-08-14', mesFatura: null });
  const lista = prepararImportacao(d, [p4]);
  aplicarImportacao(d, lista, novoId, '2026-12-08T12:00:00.000Z');
  assert.equal(d.comprasCartao.length, 1);
  assert.deepEqual([d.comprasCartao[0].parcelas, d.comprasCartao[0].pendente], [5, undefined]);
  const p4ok = { ...p4, id: 'p4b', pendente: false };
  assert.equal(prepararImportacao(d, [p4ok]).length, 0);
});

test('saldo do banco: compara com o app só se a busca foi hoje, e acerta mexendo só no saldo inicial', () => {
  const d = dadosPadrao();
  d.lancamentos.push({ id: 'l1', tipo: 'gasto', valor: 10000, data: '2026-12-05', categoriaId: 'mercado', descricao: 'Mercado' });
  assert.equal(atualizarContas(d, [{ nome: 'Conta', saldo: 'x' }], 'x'), false);
  const agora = new Date(2026, 11, 9, 10, 0).toISOString();
  assert.ok(atualizarContas(d, [{ nome: 'Conta', saldo: 7068 }], agora));
  assert.equal(comparacaoSaldo(d, '2026-12-10'), null, 'saldo de outro dia não vale');
  assert.deepEqual(comparacaoSaldo(d, '2026-12-09'), { banco: 7068, app: -10000, diferenca: 17068, em: agora });

  acertarSaldo(d, 7068, '2026-12-09');
  assert.deepEqual(d.saldoInicial, { valor: 7068, data: '2026-12-09' });
  assert.equal(comparacaoSaldo(d, '2026-12-09').diferenca, 0);

  d.saldoInicial = { valor: 100000, data: '2026-11-01' };
  acertarSaldo(d, 7068, '2026-12-09');
  assert.deepEqual(d.saldoInicial, { valor: 17068, data: '2026-11-01' });
  assert.equal(comparacaoSaldo(d, '2026-12-09').diferenca, 0);
  const r = validarDados(JSON.parse(JSON.stringify(d)));
  assert.ok(r.ok, r.erro);
  assert.deepEqual(r.dados.banco.contas, [{ nome: 'Conta', saldo: 7068 }]);
});

test('faturas fechadas do banco ficam guardadas com o cartão e passam na validação', () => {
  const d = dadosPadrao();
  atualizarCartoes(d, [{ nome: 'Gold', limite: 35000, disponivel: -11999, fatura: 46999, vencimento: '2026-12-10',
    faturas: [{ mes: '2026-12', total: 18716 }, { mes: 'ruim', total: 1 }] }], '2026-12-09T12:00:00.000Z');
  assert.deepEqual(d.banco.cartoes[0].faturas, [{ mes: '2026-12', total: 18716 }]);
  const r = validarDados(JSON.parse(JSON.stringify(d)));
  assert.ok(r.ok, r.erro);
  assert.deepEqual(r.dados.banco.cartoes[0].faturas, [{ mes: '2026-12', total: 18716 }]);
});

test('fatura paga antes do vencimento sai da conta no dia do pagamento', async () => {
  const { saldoEm } = await import('../js/calculos.js');
  const d = dadosPadrao();
  d.cartao.diaVencimento = 10;
  d.comprasCartao.push({ id: 'c', valorTotal: 18716, parcelas: 1, primeiraParcela: '2026-12', dataCompra: '2026-11-20',
    categoriaId: 'compras', descricao: 'Loja', forma: 'cartao', dia: null });
  assert.equal(saldoEm(d, '2026-12-05'), 0, 'sem saber do pagamento, sai no vencimento (dia 10)');
  atualizarCartoes(d, [{ nome: 'X', limite: 35000, disponivel: 0, vencimento: '2026-12-10',
    faturas: [{ mes: '2026-12', total: 18716, pagaEm: '2026-12-04' }] }], '2026-12-09T12:00:00.000Z');
  assert.equal(saldoEm(d, '2026-12-05'), -18716, 'paga dia 4: já saiu');
  assert.equal(saldoEm(d, '2026-12-31'), -18716, 'e não sai de novo no vencimento');
  assert.ok(validarDados(JSON.parse(JSON.stringify(d))).ok);
});

function divida(extra = {}) {
  // Dívida com uma pessoa: R$ 300 em 3× de R$ 100, por Pix todo dia 5, a partir de nov/2026.
  return { id: 'div', valorTotal: 30000, parcelas: 3, primeiraParcela: '2026-11', dataCompra: '2026-10-20',
    categoriaId: 'outros-gasto', descricao: 'Dívida João', forma: 'outro', dia: 5, ...extra };
}

test('Pix que paga uma parcela fora do cartão confirma a parcela (não duplica) e conta na data do Pix', async () => {
  const { saldoEm } = await import('../js/calculos.js');
  const d = dadosPadrao();
  d.comprasCartao.push(divida());
  const pix = tx({ id: 'pix-1', descricao: 'Pix enviado JOAO SILVA', valor: 10000, data: '2026-12-12' });
  const lista = prepararImportacao(d, [pix]);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].parcela?.mes, '2026-12', 'mesmo valor e o nome bate: até 10 dias de diferença');
  assert.deepEqual(aplicarImportacao(d, lista, novoId, '2026-12-13T12:00:00.000Z'), { novos: 0, confirmados: 1 });
  assert.equal(d.lancamentos.length, 0);
  assert.deepEqual(d.comprasCartao[0].pagamentos, [{ mes: '2026-12', data: '2026-12-12', valor: 10000 }]);
  assert.equal(saldoEm(d, '2026-12-11'), -10000, 'antes do Pix só a parcela de novembro saiu');
  assert.equal(saldoEm(d, '2026-12-12'), -20000);
  assert.deepEqual(parcelasEmAberto(d).map((p) => p.mes), ['2026-11', '2027-01']);
  const r = validarDados(JSON.parse(JSON.stringify(d)));
  assert.ok(r.ok, r.erro);
  assert.equal(r.dados.comprasCartao[0].pagamentos.length, 1);
});

test('Pix de outro valor ou sem relação não confirma parcela', () => {
  const d = dadosPadrao();
  d.comprasCartao.push(divida());
  const lista = prepararImportacao(d, [
    tx({ id: 'a', descricao: 'Pix enviado MARIA', valor: 10000, data: '2026-12-20' }),
    tx({ id: 'b', descricao: 'Pix enviado JOAO', valor: 25000, data: '2026-12-05' }),
  ]);
  assert.ok(lista.every((r) => !r.parcela));
});

test('repetido já importado de uma parcela paga por Pix: juntar marca a parcela paga e apaga o importado', () => {
  const d = dadosPadrao();
  d.comprasCartao.push(divida());
  d.lancamentos.push({ id: 'imp', tipo: 'gasto', valor: 10000, data: '2026-11-06', categoriaId: 'outros-gasto',
    descricao: 'Pix enviado Joao', importado: true });
  const pares = acharDuplicados(d);
  assert.equal(pares.length, 1);
  assert.equal(pares[0].tipo, 'parcela');
  juntarPar(d, pares[0]);
  assert.equal(d.lancamentos.length, 0);
  assert.deepEqual(d.comprasCartao[0].pagamentos, [{ mes: '2026-11', data: '2026-11-06', valor: 10000 }]);
  assert.equal(acharDuplicados(d).length, 0);
});

test('acertar tudo: junta, confirma, inclui o que falta e deixa o saldo igual ao do banco', async () => {
  const { saldoEm } = await import('../js/calculos.js');
  const d = dadosPadrao();
  d.saldoInicial = { valor: 50000, data: '2026-11-01' };
  d.comprasCartao.push(divida());
  d.lancamentos.push(
    { id: 'm1', tipo: 'gasto', valor: 4990, data: '2026-12-01', categoriaId: 'alimentacao-fora', descricao: 'Pizza' },
    { id: 'b1', tipo: 'gasto', valor: 4990, data: '2026-12-02', categoriaId: 'outros-gasto', descricao: 'PIZZARIA', importado: true },
  );
  d.banco.importados = ['b1-banco']; // o repetido veio de uma busca anterior
  const agora = new Date(2026, 11, 9, 10, 0).toISOString();
  const resposta = {
    transacoes: [
      tx({ id: 'p1', descricao: 'Pix enviado Joao', valor: 10000, data: '2026-11-05' }),
      tx({ id: 'p2', descricao: 'Pix enviado Joao', valor: 10000, data: '2026-12-04' }),
      tx({ id: 'x1', descricao: 'Padaria', valor: 1500, data: '2026-12-03' }),
      tx({ id: 'b1-banco', descricao: 'PIZZARIA', valor: 4990, data: '2026-12-02' }),
    ],
    contas: [{ nome: 'Conta', saldo: 7068 }],
    cartoes: [],
  };
  const r = acertarTudo(d, resposta, '2026-12-09', agora, novoId);
  assert.equal(r.juntados, 1);
  assert.equal(r.confirmados, 2, 'as duas parcelas pagas por Pix');
  assert.equal(r.novos, 1, 'só a padaria era nova');
  assert.equal(r.saldoBanco, 7068);
  assert.equal(saldoEm(d, '2026-12-09'), 7068);
  assert.equal(d.lancamentos.filter((l) => l.descricao === 'Pizza').length, 1);
  assert.equal(d.comprasCartao[0].pagamentos.length, 2);
  assert.ok(validarDados(JSON.parse(JSON.stringify(d))).ok);
  const r2 = acertarTudo(d, resposta, '2026-12-09', agora, novoId);
  assert.deepEqual([r2.juntados, r2.confirmados, r2.novos], [0, 0, 0], 'rodar de novo não muda nada');
  assert.equal(saldoEm(d, '2026-12-09'), 7068);
});

test('recomeçar só com o banco: apaga tudo que estava, traz o banco e o saldo fica igual ao do banco', async () => {
  const { saldoEm } = await import('../js/calculos.js');
  const d = dadosPadrao();
  d.saldoInicial = { valor: 99999, data: '2026-10-01' };
  d.comprasCartao.push(divida());
  d.lancamentos.push(
    { id: 'm1', tipo: 'gasto', valor: 4990, data: '2026-12-01', categoriaId: 'alimentacao-fora', descricao: 'Pizza' },
    { id: 'b1', tipo: 'gasto', valor: 4990, data: '2026-12-02', categoriaId: 'outros-gasto', descricao: 'PIZZARIA', importado: true },
  );
  d.fixas.push({ id: 'f1', tipo: 'entrada', descricao: 'Salário', valor: 300000, dia: 5, categoriaId: 'salario', inicio: '2026-01', fim: null });
  d.banco.importados = ['b1-banco'];
  const agora = new Date(2026, 11, 9, 10, 0).toISOString();
  const resposta = {
    desde: '2026-09-10',
    transacoes: [
      tx({ id: 'b1-banco', descricao: 'PIZZARIA', valor: 4990, data: '2026-12-02' }),
      tx({ id: 'x1', descricao: 'Padaria', valor: 1500, data: '2026-12-03' }),
      tx({ id: 'tr', descricao: 'Transferência', categoriaBanco: 'Same person transfer', valor: 5000, data: '2026-12-04' }),
    ],
    contas: [{ nome: 'Conta', saldo: 7068 }],
    cartoes: [],
  };
  const sem = JSON.parse(JSON.stringify(d));
  const r = recomecarPeloBanco(d, resposta, '2026-12-09', agora, novoId, { manterFixas: true });
  assert.deepEqual([r.apagados, r.seus, r.trazidos, r.fixasApagadas, r.saldoBanco], [3, 2, 2, 0, 7068]);
  assert.deepEqual(d.lancamentos.map((l) => l.descricao).sort(), ['PIZZARIA', 'Padaria']);
  assert.ok(d.lancamentos.every((l) => l.importado));
  assert.equal(d.comprasCartao.length, 0);
  assert.equal(d.fixas.length, 1, 'fixas ficam por padrão');
  assert.equal(d.saldoInicial.data, '2026-09-10');
  assert.equal(saldoEm(d, '2026-12-09'), 7068);
  assert.ok(validarDados(JSON.parse(JSON.stringify(d))).ok);

  const r2 = recomecarPeloBanco(sem, resposta, '2026-12-09', agora, novoId);
  assert.deepEqual([r2.fixasApagadas, sem.fixas.length], [1, 0], 'por padrão apaga as fixas também');
  assert.equal(saldoEm(sem, '2026-12-09'), 7068);
});

test('depois de buscar, o saldo de hoje fica igual ao do banco sem precisar tocar em nada', async () => {
  const { saldoEm } = await import('../js/calculos.js');
  const d = dadosPadrao();
  d.lancamentos.push({ id: 'l', tipo: 'gasto', valor: 5000, data: '2026-12-05', categoriaId: 'mercado', descricao: 'Mercado' });
  assert.equal(saldoIgualAoBanco(d, '2026-12-09'), false, 'sem saldo do banco não mexe');
  atualizarContas(d, [{ nome: 'Conta', saldo: 7068 }], new Date(2026, 11, 9, 10, 0).toISOString());
  assert.equal(saldoIgualAoBanco(d, '2026-12-09'), true);
  assert.equal(saldoEm(d, '2026-12-09'), 7068);
  assert.equal(saldoIgualAoBanco(d, '2026-12-09'), false, 'já está igual');
});
