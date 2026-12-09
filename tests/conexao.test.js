import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  enderecoValido, codigoValido, lerConexao, salvarConexao, chamarServidor,
} from '../js/conexao.js';

function armazenamento() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

const CODIGO = 'um-codigo-bem-longo-123';

test('endereço: só https (ou http local), sem senha, busca ou âncora', () => {
  assert.equal(enderecoValido(' https://x.workers.dev/ '), 'https://x.workers.dev');
  assert.equal(enderecoValido('http://localhost:8787'), 'http://localhost:8787');
  assert.equal(enderecoValido('http://x.workers.dev'), null);
  assert.equal(enderecoValido('https://a:b@x.dev'), null);
  assert.equal(enderecoValido('https://x.dev/?a=1'), null);
  assert.equal(enderecoValido('javascript:alert(1)'), null);
  assert.equal(enderecoValido('x.dev'), null);
});

test('código precisa ter pelo menos 12 caracteres', () => {
  assert.ok(codigoValido(CODIGO));
  assert.ok(!codigoValido('curto'));
});

test('salva, lê e apaga a conexão numa chave separada', () => {
  const s = armazenamento();
  assert.equal(lerConexao(s), null);
  assert.ok(salvarConexao({ endereco: 'https://x.dev', codigo: CODIGO, extra: 1 }, s));
  assert.deepEqual(lerConexao(s), { endereco: 'https://x.dev', codigo: CODIGO });
  assert.ok(!s.m.has('financas.v1'));
  salvarConexao(null, s);
  assert.equal(lerConexao(s), null);
  s.setItem('financas.banco', '{quebrado');
  assert.equal(lerConexao(s), null);
});

test('chama o servidor com o código no cabeçalho e traduz os erros', async () => {
  const conexao = { endereco: 'https://x.dev', codigo: CODIGO };
  let pedido;
  const ok = await chamarServidor(conexao, '/status', async (url, opcoes) => {
    pedido = { url, opcoes };
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  assert.deepEqual(ok, { ok: true, corpo: { ok: true } });
  assert.equal(pedido.url, 'https://x.dev/status');
  assert.equal(pedido.opcoes.headers.Authorization, `Bearer ${CODIGO}`);

  const r401 = await chamarServidor(conexao, '/status', async () => new Response('{}', { status: 401 }));
  assert.equal(r401.erro, 'Código de acesso incorreto.');
  const r502 = await chamarServidor(conexao, '/status', async () => new Response(JSON.stringify({ erro: 'Pluggy fora' }), { status: 502 }));
  assert.equal(r502.erro, 'Pluggy fora');
  const rede = await chamarServidor(conexao, '/status', async () => { throw new TypeError('rede'); });
  assert.match(rede.erro, /Não foi possível falar com o servidor/);
});
