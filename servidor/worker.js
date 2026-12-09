// Servidor intermediário (Cloudflare Worker) entre o app e a Pluggy.
// Guarda as chaves da Pluggy (o app nunca as vê) e só responde a quem tem o código de acesso do app.
//
// Segredos (wrangler secret put): PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET, PLUGGY_ITEM_IDS (ids separados
// por vírgula), CODIGO_APP (código de acesso digitado no app, mínimo 12 caracteres).
// Proteção contra tentativas (Durable Object TENTATIVAS, um por endereço IP): depois de 10 códigos
// errados em 10 minutos, o endereço fica bloqueado por 15 minutos. Torna inviável adivinhar o código.
// Variável (wrangler.toml): ORIGENS (endereços do app, separados por vírgula).
//
// Rotas (todas exigem "Authorization: Bearer <CODIGO_APP>"):
//   GET /status                      → { ok, bancos: [{ nome, situacao, atualizadoEm }], avisos }
//   GET /transacoes?desde=AAAA-MM-DD → { transacoes: [...], cartoes: [{ nome, limite, disponivel, fatura, vencimento }], avisos }
// Não registra (log) nenhum dado de transação.

import {
  converterTransacao, regraFatura, mesesDasFaturas, avisoDoItem, resumoDoCartao, resumoDaConta,
  inferirRegra, completarFaturas, totaisDasFaturas, marcarPagas, dataLocal,
} from './pluggy.js';

const API = 'https://api.pluggy.ai';
const MAX_DIAS = 90;
const MIN_CODIGO = 12;
const MAX_PAGINAS = 6;
const CHAVE_VALE_MS = 100 * 60 * 1000; // a apiKey da Pluggy vale 2 h; renova antes

const MAX_ERROS = 10;
const JANELA_MS = 10 * 60 * 1000;
const BLOQUEIO_MS = 15 * 60 * 1000;
const RODADA_CONTADOR = 2;

let chaveEmCache = null;

/**
 * Contador de códigos errados de um endereço IP (Durable Object: uma instância por IP, contagem exata).
 * GET https://t/bloqueado → { bloqueado }; POST https://t/erro → registra um erro.
 */
export class Tentativas {
  constructor(estado) {
    this.armazenamento = estado.storage;
  }

  async fetch(request) {
    const agora = Date.now();
    const ate = (await this.armazenamento.get('ate')) ?? 0;
    if (request.method === 'POST') {
      const erros = ((await this.armazenamento.get('erros')) ?? []).filter((t) => t > agora - JANELA_MS);
      erros.push(agora);
      if (erros.length >= MAX_ERROS) {
        await this.armazenamento.put('ate', agora + BLOQUEIO_MS);
        await this.armazenamento.put('erros', []);
      } else {
        await this.armazenamento.put('erros', erros);
      }
    }
    return new Response(JSON.stringify({ bloqueado: ate > agora }), { headers: { 'Content-Type': 'application/json' } });
  }
}

function contador(request, env) {
  if (!env.TENTATIVAS) return null;
  const ip = request.headers.get('CF-Connecting-IP') ?? 'sem-ip';
  // Trocar RODADA_CONTADOR zera todos os bloqueios (contadores novos).
  return env.TENTATIVAS.get(env.TENTATIVAS.idFromName(`${RODADA_CONTADOR}:${ip}`));
}

/** Só para os testes: esquece a apiKey guardada. */
export function esquecerChave() {
  chaveEmCache = null;
}

class ErroPluggy extends Error {
  constructor(etapa, status) {
    super(`Pluggy respondeu ${status} em ${etapa}`);
    this.etapa = etapa;
    this.status = status;
  }
}

// ---------- respostas, CORS e acesso ----------

function origensPermitidas(env) {
  return String(env.ORIGENS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
}

function cabecalhosCors(origem) {
  return origem ? {
    'Access-Control-Allow-Origin': origem,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  } : {};
}

function json(corpo, status, origem) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...cabecalhosCors(origem),
    },
  });
}

async function iguais(a, b) {
  // Compara os resumos SHA-256 em tempo constante (não vaza o código pelo tempo de resposta).
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  const va = new Uint8Array(x);
  const vb = new Uint8Array(y);
  let dif = 0;
  for (let i = 0; i < va.length; i++) dif |= va[i] ^ vb[i];
  return dif === 0;
}

async function autorizado(request, env) {
  const codigo = String(env.CODIGO_APP ?? '');
  if (codigo.length < MIN_CODIGO) return false; // servidor mal configurado: recusa tudo
  const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '');
  if (!m) return false;
  return iguais(m[1], codigo);
}

// ---------- Pluggy ----------

async function chavePluggy(env, renovar = false) {
  if (!renovar && chaveEmCache && chaveEmCache.expira > Date.now()) return chaveEmCache.chave;
  const r = await fetch(`${API}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: env.PLUGGY_CLIENT_ID, clientSecret: env.PLUGGY_CLIENT_SECRET }),
  });
  if (!r.ok) throw new ErroPluggy('autenticação', r.status);
  const { apiKey } = await r.json();
  if (typeof apiKey !== 'string' || !apiKey) throw new ErroPluggy('autenticação', 'sem apiKey');
  chaveEmCache = { chave: apiKey, expira: Date.now() + CHAVE_VALE_MS };
  return apiKey;
}

async function pluggy(env, caminho, etapa) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const r = await fetch(`${API}${caminho}`, { headers: { 'X-API-KEY': await chavePluggy(env, tentativa > 0) } });
    if (r.status === 401 || r.status === 403) {
      if (tentativa === 0) continue; // chave pode ter vencido antes do previsto
    }
    if (!r.ok) throw new ErroPluggy(etapa, r.status);
    return r.json();
  }
  throw new ErroPluggy(etapa, 401);
}

function proximaPagina(next, base) {
  if (typeof next !== 'string' || !next) return null;
  if (next.startsWith('http')) {
    const u = new URL(next);
    return u.origin === API ? `${u.pathname}${u.search}` : null;
  }
  if (next.startsWith('/')) return next;
  if (next.startsWith('?')) return `/v2/transactions${next}`;
  return `${base}&after=${encodeURIComponent(next)}`;
}

async function transacoesDaConta(env, contaId, desde, ate) {
  const base = `/v2/transactions?accountId=${encodeURIComponent(contaId)}&dateFrom=${desde}&dateTo=${ate}`;
  const todas = [];
  let caminho = base;
  for (let i = 0; caminho && i < MAX_PAGINAS; i++) {
    const r = await pluggy(env, caminho, 'transações');
    todas.push(...(Array.isArray(r.results) ? r.results : []));
    caminho = proximaPagina(r.next, base);
  }
  return todas;
}

function idsDosItens(env) {
  return String(env.PLUGGY_ITEM_IDS ?? '').split(',').map((s) => s.trim())
    .filter((s) => /^[0-9a-f-]{36}$/i.test(s));
}

async function lerItens(env, hoje) {
  const itens = [];
  const avisos = [];
  for (const id of idsDosItens(env)) {
    const item = await pluggy(env, `/items/${id}`, 'conexão');
    const aviso = avisoDoItem(item, hoje);
    if (aviso) avisos.push(aviso.texto);
    itens.push({ id, item, usar: !aviso?.grave });
  }
  return { itens, avisos };
}

async function buscarTransacoes(env, desde, ate, hoje) {
  const { itens, avisos } = await lerItens(env, hoje);
  const transacoes = [];
  const cartoes = [];
  const contasCorrentes = [];
  for (const { id, usar } of itens) {
    if (!usar) continue;
    const contas = await pluggy(env, `/accounts?itemId=${id}`, 'contas');
    for (const conta of contas.results ?? []) {
      if (conta.type !== 'BANK' && conta.type !== 'CREDIT') continue;
      const fatura = { porId: new Map(), regra: null };
      const saldoDaConta = resumoDaConta(conta);
      if (saldoDaConta) contasCorrentes.push(saldoDaConta);
      const resumo = conta.type === 'CREDIT' ? resumoDoCartao(conta) : null;
      if (conta.type === 'CREDIT') {
        fatura.regra = regraFatura(conta);
        try {
          const faturas = await pluggy(env, `/bills?accountId=${encodeURIComponent(conta.id)}`, 'faturas');
          fatura.porId = mesesDasFaturas(faturas.results);
          if (resumo) resumo.faturas = totaisDasFaturas(faturas.results);
        } catch {
          // sem faturas: usa a regra de fechamento, a descoberta pelas transações ou a do app
        }
        if (resumo) cartoes.push(resumo);
      }
      const daConta = [];
      for (const tx of await transacoesDaConta(env, conta.id, desde, ate)) {
        const t = await converterTransacao(tx, conta, fatura);
        if (t) daConta.push(t);
      }
      if (conta.type === 'CREDIT') {
        const regra = fatura.regra ?? inferirRegra(daConta, dataLocal(conta.creditData?.balanceDueDate));
        completarFaturas(daConta, regra, hoje);
        if (resumo?.faturas) marcarPagas(resumo.faturas, daConta);
      }
      transacoes.push(...daConta);
    }
  }
  return { transacoes, cartoes, contas: contasCorrentes, avisos };
}

// ---------- rotas ----------

function hojeNoBrasil() {
  return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function somarDias(data, n) {
  const [a, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

function mensagemDeErro(e) {
  if (e instanceof ErroPluggy) {
    if (e.etapa === 'autenticação') return 'O servidor não conseguiu entrar na Pluggy. Confira as chaves da Pluggy.';
    if (e.status === 429) return 'A Pluggy pediu para esperar um pouco. Tente de novo em 1 minuto.';
    if (e.status === 404 && e.etapa === 'conexão') return 'Uma conexão cadastrada no servidor não existe mais. Atualize os ids no servidor.';
    return `A Pluggy não respondeu como esperado (${e.etapa}, ${e.status}). Tente de novo mais tarde.`;
  }
  return 'Erro inesperado no servidor. Tente de novo mais tarde.';
}

export default {
  async fetch(request, env) {
    const permitidas = origensPermitidas(env);
    const origemPedido = request.headers.get('Origin');
    if (origemPedido && !permitidas.includes(origemPedido)) return json({ erro: 'Origem não permitida.' }, 403, null);
    const origem = origemPedido ?? null;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cabecalhosCors(origem) });
    if (request.method !== 'GET') return json({ erro: 'Método não permitido.' }, 405, origem);
    const tentativas = contador(request, env);
    const bloqueado = () => json({ erro: 'Muitas tentativas erradas. Espere 15 minutos e tente de novo.' }, 429, origem);
    if (tentativas && (await (await tentativas.fetch('https://t/bloqueado')).json()).bloqueado) return bloqueado();
    if (!(await autorizado(request, env))) {
      if (tentativas) await tentativas.fetch('https://t/erro', { method: 'POST' });
      return json({ erro: 'Código de acesso inválido.' }, 401, origem);
    }

    const url = new URL(request.url);
    const hoje = hojeNoBrasil();
    try {
      if (url.pathname === '/status') {
        const { itens, avisos } = await lerItens(env, hoje);
        const bancos = itens.map(({ item }) => ({
          nome: item?.connector?.name ?? 'Banco',
          situacao: item?.status ?? null,
          atualizadoEm: item?.lastUpdatedAt ?? item?.updatedAt ?? null,
        }));
        return json({ ok: true, bancos, avisos }, 200, origem);
      }
      if (url.pathname === '/transacoes') {
        const pedido = url.searchParams.get('desde');
        const minimo = somarDias(hoje, -MAX_DIAS);
        if (pedido != null && !/^\d{4}-\d{2}-\d{2}$/.test(pedido)) return json({ erro: 'Data inválida.' }, 400, origem);
        const desde = pedido && pedido > minimo ? (pedido > hoje ? hoje : pedido) : minimo;
        const r = await buscarTransacoes(env, desde, hoje, hoje);
        return json({ ...r, desde, ate: hoje }, 200, origem);
      }
      return json({ erro: 'Rota não encontrada.' }, 404, origem);
    } catch (e) {
      return json({ erro: mensagemDeErro(e) }, 502, origem);
    }
  },
};
