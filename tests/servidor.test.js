// Servidor (Cloudflare Worker): conversão da Pluggy e rotas, com a Pluggy simulada (sem rede).
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  dataLocal, converterTransacao, regraFatura, mesPelaRegra, mesesDasFaturas, avisoDoItem, resumoDoCartao, resumoDaConta,
  inferirRegra, completarFaturas, totaisDasFaturas, marcarPagas,
} from '../servidor/pluggy.js';
import worker, { esquecerChave, Tentativas } from '../servidor/worker.js';
import { transacaoValida } from '../js/banco.js';

const BANCO = { id: 'acc-1', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'Conta Corrente', balance: 70.68 };
const CARTAO = {
  id: 'acc-2', type: 'CREDIT', subtype: 'CREDIT_CARD', name: 'Cartão Black',
  balance: 469.99,
  creditData: {
    balanceCloseDate: '2026-12-03T03:00:00.000Z', balanceDueDate: '2026-12-10T03:00:00.000Z',
    creditLimit: 5000, availableCreditLimit: 3210.55,
  },
};

test('data em UTC vira data de Brasília; meia-noite UTC é "só a data"', () => {
  assert.equal(dataLocal('2026-12-05T00:00:00.000Z'), '2026-12-05');
  assert.equal(dataLocal('2026-12-05T02:30:00.000Z'), '2026-12-04');
  assert.equal(dataLocal('2026-12-05T15:00:00.000Z'), '2026-12-05');
  assert.equal(dataLocal('2026-12-05'), '2026-12-05');
  assert.equal(dataLocal('lixo'), null);
  assert.equal(dataLocal(undefined), null);
});

test('conta: DEBIT é gasto, CREDIT é entrada; valor em centavos positivos', async () => {
  const g = await converterTransacao({ id: 't1', amount: -212.45, type: 'DEBIT', date: '2026-12-05T00:00:00.000Z', description: 'Mercado', status: 'POSTED' }, BANCO);
  assert.deepEqual([g.conta, g.tipo, g.valor, g.data, g.pendente], ['conta', 'gasto', 21245, '2026-12-05', false]);
  const e = await converterTransacao({ id: 't2', amount: 2482.26, type: 'CREDIT', date: '2026-12-05T00:00:00.000Z', description: 'Salário', status: 'PENDING' }, BANCO);
  assert.deepEqual([e.tipo, e.valor, e.pendente], ['entrada', 248226, true]);
  assert.ok(transacaoValida(g) && transacaoValida(e));
  assert.equal(await converterTransacao({ id: 't3', amount: 0, date: '2026-12-05' }, BANCO), null);
  assert.equal(await converterTransacao({ id: 't4', amount: -1, date: '2026-12-05' }, { type: 'INVESTMENT' }), null);
});

test('cartão: positivo é compra (ignora o "type"), negativo é pagamento; parcelas e fatura', async () => {
  const fatura = { porId: new Map([['bill-1', '2027-01']]), regra: regraFatura(CARTAO) };
  const compra = await converterTransacao({
    id: 'c1', amount: 100, type: 'CREDIT', date: '2026-12-08T00:00:00.000Z', description: 'LOJA X PARC 03/10',
    creditCardMetadata: { installmentNumber: 3, totalInstallments: 10, totalAmount: 1000, purchaseDate: '2026-10-08T00:00:00.000Z', billId: 'bill-1' },
  }, CARTAO, fatura);
  assert.equal(compra.tipo, 'gasto');
  assert.deepEqual(
    [compra.cartao.parcela, compra.cartao.totalParcelas, compra.cartao.valorTotal, compra.cartao.dataCompra, compra.cartao.mesFatura],
    [3, 10, 100000, '2026-10-08', '2027-01'],
  );
  assert.match(compra.cartao.idCompra, /^c[0-9a-f]{20}$/);
  assert.ok(transacaoValida(compra));

  // mesma compra, outra parcela → mesmo idCompra
  const outra = await converterTransacao({
    id: 'c2', amount: 100, date: '2027-01-08T00:00:00.000Z', description: 'LOJA X PARC 04/10',
    creditCardMetadata: { installmentNumber: 4, totalInstallments: 10, purchaseDate: '2026-10-08T00:00:00.000Z' },
  }, CARTAO, fatura);
  assert.equal(outra.cartao.idCompra, compra.cartao.idCompra);

  const pagamento = await converterTransacao({ id: 'c3', amount: -500, date: '2026-12-10T00:00:00.000Z', description: 'Pagamento recebido' }, CARTAO, fatura);
  assert.equal(pagamento.tipo, 'entrada');
  assert.equal(pagamento.cartao.idCompra, null);
});

test('regra de fatura pelo fechamento: compra no dia do fechamento vai para a seguinte', () => {
  const regra = regraFatura(CARTAO); // fecha dia 3, vence no mesmo mês
  assert.deepEqual(regra, { diaFechamento: 3, deslocamento: 0 });
  assert.equal(mesPelaRegra('2026-12-02', regra), '2026-12');
  assert.equal(mesPelaRegra('2026-12-03', regra), '2027-01');
  assert.equal(mesPelaRegra('2026-12-20', regra), '2027-01');
  const virada = regraFatura({ creditData: { balanceCloseDate: '2026-12-28', balanceDueDate: '2027-01-05' } });
  assert.deepEqual(virada, { diaFechamento: 28, deslocamento: 1 });
  assert.equal(mesPelaRegra('2027-02-27', virada), '2027-03');
  assert.equal(mesPelaRegra('2027-02-28', { diaFechamento: 30, deslocamento: 0 }), '2027-03', 'fechamento 30 em fevereiro = último dia');
  assert.equal(regraFatura({}), null);
  assert.equal(mesPelaRegra('2026-12-02', null), null);
  assert.equal(mesesDasFaturas([{ id: 'b', dueDate: '2027-02-10T03:00:00.000Z' }, { id: 1 }]).get('b'), '2027-02');
});

test('limite do cartão em centavos, como o banco informa', () => {
  assert.deepEqual(resumoDoCartao(CARTAO),
    { nome: 'Cartão Black', limite: 500000, disponivel: 321055, fatura: 46999, vencimento: '2026-12-10' });
  assert.equal(resumoDoCartao(BANCO), null);
  assert.equal(resumoDaConta(CARTAO), null);
  assert.equal(resumoDaConta({ type: 'BANK', name: 'Conta' }), null, 'sem saldo');
  assert.deepEqual(resumoDaConta({ type: 'BANK', name: 'Conta', balance: -33.82 }), { nome: 'Conta', saldo: -3382 });
  assert.equal(resumoDoCartao({ type: 'CREDIT', creditData: {} }), null);
});

test('avisos da conexão: vencida, desatualizada, vencendo em 30 dias', () => {
  assert.equal(avisoDoItem({ status: 'UPDATED', consentExpiresAt: '2027-11-01T00:00:00.000Z' }, '2026-12-09'), null);
  assert.equal(avisoDoItem({ status: 'LOGIN_ERROR', executionStatus: 'USER_AUTHORIZATION_EXPIRED', connector: { name: 'MeuPluggy' } }, '2026-12-09').grave, true);
  assert.equal(avisoDoItem({ status: 'OUTDATED' }, '2026-12-09').grave, false);
  assert.match(avisoDoItem({ status: 'UPDATED', consentExpiresAt: '2026-12-20T00:00:00.000Z' }, '2026-12-09').texto, /20\/12\/2026/);
});

// ---------- rotas do Worker com a Pluggy simulada ----------

const ITEM = '11111111-2222-3333-4444-555555555555';
const ENV = {
  ORIGENS: 'https://lukkinhaz.github.io',
  CODIGO_APP: 'codigo-de-teste-bem-longo',
  PLUGGY_CLIENT_ID: 'id', PLUGGY_CLIENT_SECRET: 'segredo', PLUGGY_ITEM_IDS: ITEM,
};
const fetchOriginal = globalThis.fetch;
let chamadas;

function pluggyFalsa(url, opcoes = {}) {
  const u = new URL(url);
  chamadas.push(`${opcoes.method ?? 'GET'} ${u.pathname}${u.search}`);
  const resp = (corpo, status = 200) => Promise.resolve(new Response(JSON.stringify(corpo), { status }));
  if (u.pathname === '/auth') {
    const corpo = JSON.parse(opcoes.body);
    return corpo.clientSecret === 'segredo' ? resp({ apiKey: 'k' }) : resp({}, 401);
  }
  if (opcoes.headers?.['X-API-KEY'] !== 'k') return resp({}, 401);
  if (u.pathname === `/items/${ITEM}`) return resp({ id: ITEM, status: 'UPDATED', connector: { name: 'MeuPluggy' }, consentExpiresAt: '2027-11-01T00:00:00.000Z' });
  if (u.pathname === '/accounts') return resp({ results: [BANCO, CARTAO] });
  if (u.pathname === '/bills') return resp({ results: [] });
  if (u.pathname === '/v2/transactions') {
    const conta = u.searchParams.get('accountId');
    if (conta === 'acc-1' && !u.searchParams.get('after')) {
      return resp({ results: [{ id: 'b1', amount: -10, type: 'DEBIT', date: '2026-12-05T00:00:00.000Z', description: 'Padaria' }], next: 'cursor-2' });
    }
    if (conta === 'acc-1') return resp({ results: [{ id: 'b2', amount: 50, type: 'CREDIT', date: '2026-12-06T00:00:00.000Z', description: 'Pix recebido' }], next: null });
    return resp({ results: [{ id: 'k1', amount: 30, date: '2026-12-02T00:00:00.000Z', description: 'Cinema' }], next: null });
  }
  return resp({}, 404);
}

beforeEach(() => {
  chamadas = [];
  esquecerChave();
  globalThis.fetch = pluggyFalsa;
});
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

const pedir = (caminho, { codigo = ENV.CODIGO_APP, origem = 'https://lukkinhaz.github.io', metodo = 'GET' } = {}) => {
  const headers = {};
  if (codigo) headers.Authorization = `Bearer ${codigo}`;
  if (origem) headers.Origin = origem;
  return worker.fetch(new Request(`https://srv.workers.dev${caminho}`, { method: metodo, headers }), ENV);
};

test('worker: recusa código errado, origem estranha e servidor mal configurado', async () => {
  assert.equal((await pedir('/status', { codigo: 'errado-errado-errado' })).status, 401);
  assert.equal((await pedir('/status', { codigo: null })).status, 401);
  assert.equal((await pedir('/status', { origem: 'https://site-ruim.com' })).status, 403);
  const curto = await worker.fetch(new Request('https://srv.workers.dev/status', { headers: { Authorization: 'Bearer curto' } }), { ...ENV, CODIGO_APP: 'curto' });
  assert.equal(curto.status, 401);
  assert.deepEqual(chamadas, [], 'nada chega na Pluggy sem autorização');
});

function tentativasFalsas() {
  const objetos = new Map();
  return {
    idFromName: (nome) => nome,
    get(id) {
      if (!objetos.has(id)) {
        const m = new Map();
        const estado = { storage: { get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); } } };
        objetos.set(id, new Tentativas(estado));
      }
      const obj = objetos.get(id);
      return { fetch: (url, opcoes = {}) => obj.fetch(new Request(url, opcoes)) };
    },
  };
}

test('worker: 10 códigos errados bloqueiam o endereço, mesmo com o código certo; outro endereço segue livre', async () => {
  const env = { ...ENV, TENTATIVAS: tentativasFalsas() };
  const pedirComo = (ip, codigo) => worker.fetch(new Request('https://srv.workers.dev/status', {
    headers: { Authorization: `Bearer ${codigo}`, Origin: 'https://lukkinhaz.github.io', 'CF-Connecting-IP': ip },
  }), env);
  for (let i = 0; i < 10; i++) assert.equal((await pedirComo('1.1.1.1', 'errado-errado-errado')).status, 401);
  const r = await pedirComo('1.1.1.1', ENV.CODIGO_APP);
  assert.equal(r.status, 429);
  assert.match((await r.json()).erro, /15 minutos/);
  assert.equal((await pedirComo('2.2.2.2', ENV.CODIGO_APP)).status, 200);
});

test('worker: poucos erros não bloqueiam', async () => {
  const env = { ...ENV, TENTATIVAS: tentativasFalsas() };
  const pedirComo = (codigo) => worker.fetch(new Request('https://srv.workers.dev/status', {
    headers: { Authorization: `Bearer ${codigo}`, Origin: 'https://lukkinhaz.github.io', 'CF-Connecting-IP': '3.3.3.3' },
  }), env);
  for (let i = 0; i < 9; i++) await pedirComo('errado-errado-errado');
  assert.equal((await pedirComo(ENV.CODIGO_APP)).status, 200);
});

test('worker: preflight CORS só para a origem do app', async () => {
  const r = await pedir('/transacoes', { codigo: null, metodo: 'OPTIONS' });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://lukkinhaz.github.io');
  assert.match(r.headers.get('Access-Control-Allow-Headers'), /Authorization/);
});

test('worker: /status lista os bancos', async () => {
  const r = await pedir('/status');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  const corpo = await r.json();
  assert.deepEqual(corpo.bancos.map((b) => b.nome), ['MeuPluggy']);
  assert.deepEqual(corpo.avisos, []);
});

test('worker: /transacoes junta conta (com paginação) e cartão no formato do app', async () => {
  const r = await pedir('/transacoes?desde=2026-12-01');
  assert.equal(r.status, 200);
  const corpo = await r.json();
  assert.deepEqual(corpo.transacoes.map((t) => [t.id, t.conta, t.tipo, t.valor]), [
    ['b1', 'conta', 'gasto', 1000], ['b2', 'conta', 'entrada', 5000], ['k1', 'cartao', 'gasto', 3000],
  ]);
  assert.ok(corpo.transacoes.every(transacaoValida));
  assert.equal(corpo.transacoes[2].cartao.mesFatura, '2026-12', 'compra dia 2, fecha dia 3, vence dia 10');
  assert.ok(chamadas.some((c) => c.includes('after=cursor-2')));
  assert.deepEqual(corpo.cartoes.map((c) => [c.limite, c.disponivel]), [[500000, 321055]]);
  assert.deepEqual(corpo.contas, [{ nome: 'Conta Corrente', saldo: 7068 }]);
  assert.ok(chamadas.some((c) => c.includes('dateFrom=2026-12-01')));
});

test('worker: data inválida dá 400; chaves erradas da Pluggy dão mensagem clara', async () => {
  assert.equal((await pedir('/transacoes?desde=ontem')).status, 400);
  const r = await worker.fetch(new Request('https://srv.workers.dev/status', {
    headers: { Authorization: `Bearer ${ENV.CODIGO_APP}`, Origin: 'https://lukkinhaz.github.io' },
  }), { ...ENV, PLUGGY_CLIENT_SECRET: 'errado' });
  assert.equal(r.status, 502);
  assert.match((await r.json()).erro, /chaves da Pluggy/);
});

test('descobre o fechamento do cartão pelas faturas e completa as compras sem fatura', () => {
  // Cartão que fecha dia 3 e vence dia 10 (mesmo mês): compra do dia 3 já vai para a fatura seguinte.
  const t = (data, mesFatura, pendente = false) => ({ data, pendente, cartao: { mesFatura } });
  const vistas = [t('2026-10-03', '2026-11'), t('2026-10-08', '2026-11'), t('2026-10-10', '2026-11'), t('2026-11-03', '2026-12')];
  const regra = inferirRegra(vistas, '2026-12-10');
  assert.deepEqual(regra, { diaFechamento: 3, deslocamento: 0 });
  assert.deepEqual(inferirRegra([], '2026-12-10'), { diaFechamento: 3, deslocamento: 0 }, 'sem dados: 7 dias antes do vencimento');
  assert.equal(inferirRegra([], null), null);

  const novas = [t('2026-12-03', null, true), t('2026-11-06', null, true), t('2026-12-02', null), t('2026-11-20', '2026-12')];
  completarFaturas(novas, regra, '2026-12-09');
  assert.deepEqual(novas.map((x) => x.cartao.mesFatura), ['2027-01', '2027-01', '2026-12', '2026-12'],
    'pendente vai no mínimo para a fatura aberta; confirmada usa a regra; a que já tinha fica');
});

test('totais das faturas fechadas: mês do vencimento, centavos, mais recentes primeiro', () => {
  assert.deepEqual(totaisDasFaturas([
    { id: 'a', dueDate: '2026-11-10T03:00:00.000Z', totalAmount: 259.18 },
    { id: 'b', dueDate: '2026-12-10T03:00:00.000Z', totalAmount: 187.16 },
    { id: 'c', dueDate: null, totalAmount: 1 },
  ]), [{ mes: '2026-12', total: 18716, vencimento: '2026-12-10' }, { mes: '2026-11', total: 25918, vencimento: '2026-11-10' }]);
});

test('fatura fechada paga antes do vencimento ganha a data do pagamento', () => {
  const faturas = [{ mes: '2026-12', total: 18716, vencimento: '2026-12-10' }, { mes: '2026-11', total: 43566, vencimento: '2026-11-10' }];
  marcarPagas(faturas, [
    { conta: 'cartao', tipo: 'entrada', valor: 18716, data: '2026-12-04' },
    { conta: 'cartao', tipo: 'entrada', valor: 10000, data: '2026-11-06' },
  ]);
  assert.equal(faturas[0].pagaEm, '2026-12-04');
  assert.equal(faturas[1].pagaEm, undefined, 'valor diferente não conta como pagamento');
});
