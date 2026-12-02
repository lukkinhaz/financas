import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAVE, dadosPadrao, validarDados, carregar, salvar, gerarId,
  textoBackup, lerBackup, nomeArquivoBackup, categoriaEmUso, precisaBackup,
} from '../js/dados.js';

class StorageFalso {
  constructor(inicial = {}) { this.mapa = new Map(Object.entries(inicial)); }
  getItem(k) { return this.mapa.has(k) ? this.mapa.get(k) : null; }
  setItem(k, v) { this.mapa.set(k, String(v)); }
  removeItem(k) { this.mapa.delete(k); }
}

const storageQuebrado = {
  getItem() { throw new Error('bloqueado'); },
  setItem() { throw new Error('cheio'); },
};

function comItens() {
  const d = dadosPadrao();
  d.lancamentos.push({ id: 'l1', tipo: 'gasto', valor: 1250, data: '2026-12-02', categoriaId: 'mercado', descricao: 'Feira' });
  d.comprasCartao.push({ id: 'c1', valorTotal: 60000, parcelas: 3, primeiraParcela: '2027-01', dataCompra: '2026-12-02', categoriaId: 'compras', descricao: 'Tênis', forma: 'cartao', dia: null });
  d.fixas.push({ id: 'f1', tipo: 'entrada', descricao: 'Salário', valor: 500000, categoriaId: 'salario', dia: 5, inicio: '2026-12', fim: null });
  return d;
}

const erroDe = (d) => {
  const r = validarDados(d);
  assert.equal(r.ok, false, 'deveria ser inválido');
  return r.erro;
};

test('1. dadosPadrao', () => {
  const d = dadosPadrao();
  assert.equal(d.versao, 1);
  assert.equal(d.categorias.length, 12);
  assert.equal(d.categorias.filter((c) => c.tipo === 'gasto').length, 9);
  assert.equal(d.categorias.filter((c) => c.tipo === 'entrada').length, 3);
  assert.equal(new Set(d.categorias.map((c) => c.id)).size, 12);
  assert.equal(d.cartao.diaVencimento, 10);
  assert.deepEqual([d.lancamentos, d.comprasCartao, d.fixas], [[], [], []]);
  assert.equal(d.saldoInicial, null);
  assert.equal(d.ultimoBackup, null);
  assert.notStrictEqual(dadosPadrao().categorias, d.categorias, 'cada chamada devolve um objeto novo');
});

test('2. dados padrão e dados com itens são válidos', () => {
  assert.equal(validarDados(dadosPadrao()).ok, true);
  const r = validarDados(comItens());
  assert.equal(r.ok, true);
  assert.deepEqual(r.dados, comItens());
});

test('3. formato e versão', () => {
  assert.match(erroDe('texto'), /formato/);
  assert.match(erroDe(null), /formato/);
  assert.match(erroDe({ ...dadosPadrao(), versao: 2 }), /versão/);
});

test('4. lançamento inválido', () => {
  const casos = [
    { valor: 0 }, { valor: 12.5 }, { data: '2026-02-30' },
    { categoriaId: 'nao-existe' }, { tipo: 'entrada' },
  ];
  for (const mudanca of casos) {
    const d = comItens();
    Object.assign(d.lancamentos[0], mudanca);
    assert.match(erroDe(d), /Lançamento 1/, JSON.stringify(mudanca));
  }
});

test('5. compra parcelada: limite de 60 parcelas e forma de pagamento', () => {
  const d = comItens();
  d.comprasCartao[0].parcelas = 60;
  assert.equal(validarDados(d).ok, true, '60 parcelas é o máximo');
  d.comprasCartao[0].parcelas = 61;
  assert.match(erroDe(d), /Compra parcelada 1/);

  const fora = comItens();
  Object.assign(fora.comprasCartao[0], { forma: 'outro', dia: null });
  assert.match(erroDe(fora), /Compra parcelada 1/, 'fora do cartão precisa do dia');
  fora.comprasCartao[0].dia = 15;
  assert.equal(validarDados(fora).ok, true);
  fora.comprasCartao[0].forma = 'boleto';
  assert.match(erroDe(fora), /Compra parcelada 1/);
});

test('5b. compra antiga, sem "forma", é aceita como do cartão', () => {
  const d = comItens();
  delete d.comprasCartao[0].forma;
  delete d.comprasCartao[0].dia;
  const r = validarDados(d);
  assert.equal(r.ok, true);
  assert.equal(r.dados.comprasCartao[0].forma, 'cartao');
  assert.equal(r.dados.comprasCartao[0].dia, null);
});

test('6. conta fixa com fim antes do início', () => {
  const d = comItens();
  d.fixas[0].fim = '2026-11';
  assert.match(erroDe(d), /Conta fixa 1/);
});

test('7. categorias com id repetido', () => {
  const d = dadosPadrao();
  d.categorias[1].id = d.categorias[0].id;
  assert.match(erroDe(d), /Categoria/);
});

test('8. dia de vencimento inválido', () => {
  const d = dadosPadrao();
  d.cartao.diaVencimento = 0;
  assert.match(erroDe(d), /cartão/);
});

test('9. carregar com armazenamento vazio', () => {
  const r = carregar(new StorageFalso());
  assert.deepEqual(r.dados, dadosPadrao());
  assert.equal(r.aviso, null);
});

test('10. carregar JSON corrompido guarda uma cópia', () => {
  const s = new StorageFalso({ [CHAVE]: '{x' });
  const r = carregar(s);
  assert.deepEqual(r.dados, dadosPadrao());
  assert.equal(r.aviso, 'corrompido');
  const copias = [...s.mapa.keys()].filter((k) => k.startsWith(`${CHAVE}.corrompido.`));
  assert.equal(copias.length, 1);
  assert.equal(s.getItem(copias[0]), '{x');
});

test('11. carregar com armazenamento indisponível', () => {
  assert.equal(carregar(storageQuebrado).aviso, 'indisponivel');
  assert.equal(carregar(null).aviso, 'indisponivel');
});

test('12. salvar', () => {
  const s = new StorageFalso();
  const d = comItens();
  assert.equal(salvar(s, d), true);
  assert.deepEqual(JSON.parse(s.getItem(CHAVE)), d);
  assert.deepEqual(carregar(s).dados, d);
  assert.equal(salvar(storageQuebrado, d), false);
  assert.equal(salvar(null, d), false);
});

test('13. backup de ida e volta', () => {
  const d = comItens();
  const r = lerBackup(textoBackup(d, '2026-12-02T10:00:00.000Z'));
  assert.equal(r.ok, true);
  assert.deepEqual(r.dados, d);
  assert.deepEqual(r.resumo, { lancamentos: 1, comprasCartao: 1, fixas: 1, categorias: 12 });
});

test('14. backup ilegível ou inválido', () => {
  const r = lerBackup('não é json');
  assert.equal(r.ok, false);
  assert.match(r.erro, /ilegível/);
  const invalido = lerBackup(JSON.stringify({ ...dadosPadrao(), versao: 9 }));
  assert.equal(invalido.ok, false);
});

test('15. precisaBackup', () => {
  const agora = new Date('2026-12-10T12:00:00Z');
  assert.equal(precisaBackup(dadosPadrao(), agora), false);
  const d = comItens();
  assert.equal(precisaBackup(d, agora), true);
  d.ultimoBackup = '2026-12-07T12:00:00Z';
  assert.equal(precisaBackup(d, agora), false);
  d.ultimoBackup = '2026-12-02T12:00:00Z';
  assert.equal(precisaBackup(d, agora), true);
});

test('16. categoriaEmUso', () => {
  const d = comItens();
  d.lancamentos.push({ ...d.lancamentos[0], id: 'l2' });
  d.fixas.push({ ...d.fixas[0], id: 'f2', tipo: 'gasto', categoriaId: 'mercado' });
  assert.equal(categoriaEmUso(d, 'mercado'), 3);
  assert.equal(categoriaEmUso(d, 'compras'), 1);
  assert.equal(categoriaEmUso(d, 'lazer'), 0);
});

test('17. nomeArquivoBackup e gerarId', () => {
  assert.equal(nomeArquivoBackup('2026-12-02'), 'financas-backup-2026-12-02.json');
  const a = gerarId();
  assert.equal(typeof a, 'string');
  assert.notEqual(a, gerarId());
});
