// Importação do banco (Open Finance via Pluggy, pelo servidor intermediário). Regras puras, testadas.
//
// O servidor devolve transações já no formato do app ("transação do banco"):
//   { id, conta: 'conta' | 'cartao', contaNome, data: 'AAAA-MM-DD', descricao, valor (centavos > 0),
//     tipo: 'gasto' | 'entrada', categoriaBanco: texto | null, pendente: boolean,
//     cartao?: { mesFatura: 'AAAA-MM' | null, parcela, totalParcelas, valorTotal | null,
//                dataCompra | null, idCompra | null } }
// Nada aqui acessa rede, tela ou armazenamento.

import { somarMeses, somarDias, dataValida, mesValido, mesDe } from './datas.js';
import { proximoVencimento } from './calculos.js';

export { MAX_IDS_BANCO as MAX_IDS_GUARDADOS } from './dados.js';
import { MAX_IDS_BANCO } from './dados.js';
const DIAS_DUPLICADO = 3;

const semAcento = (t) => (t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Descrição comparável: sem acento, sem "parc 02/10" e sem pontuação. */
export function normalizarDescricao(t) {
  return semAcento(t)
    .replace(/\bparc(ela)?\b\.?/g, ' ')
    .replace(/\b\d{1,2}\s*(\/|de)\s*\d{1,2}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Tira a marca de parcela do nome ("LOJA PARC 03/10" → "LOJA"): o app já mostra n/N. */
export function semMarcaDeParcela(t) {
  const limpo = String(t ?? '')
    .replace(/\s*\bparc(ela)?\b\.?\s*\d{1,2}\s*(\/|de)\s*\d{1,2}\b/gi, '')
    .replace(/\s+\d{1,2}\s*\/\s*\d{1,2}\s*$/, '')
    .replace(/[\s\-–]+$/, '')
    .trim();
  return limpo || String(t ?? '').trim();
}

// Palavras (no nome da categoria do banco ou na descrição) → categoria padrão do app.
const REGRAS_GASTO = [
  ['mercado', ['groceries', 'supermarket', 'supermercado', 'mercado', 'atacad', 'assai', 'carrefour', 'hortifruti', 'acougue', 'padaria']],
  ['alimentacao-fora', ['restaurant', 'eating out', 'food delivery', 'ifood', 'rappi', 'lanchonete', 'restaurante', 'burger', 'pizza', 'cafeteria']],
  ['transporte', ['transport', 'taxi', 'uber', '99app', 'gas station', 'fuel', 'posto', 'combust', 'estacionamento', 'parking', 'pedagio', 'toll', 'metro', 'onibus', 'sem parar']],
  ['saude', ['health', 'pharmac', 'drogaria', 'farmacia', 'droga', 'hospital', 'clinic', 'medic', 'dentist', 'laborat']],
  ['moradia', ['housing', 'rent', 'aluguel', 'condominio']],
  ['contas-casa', ['utilities', 'electricity', 'water', 'telecom', 'internet', 'energia', 'enel', 'sabesp', 'agua', 'vivo', 'claro', ' tim ', 'comgas']],
  ['lazer', ['leisure', 'entertainment', 'streaming', 'digital services', 'gaming', 'netflix', 'spotify', 'cinema', 'travel', 'viagem', 'hotel', 'ingresso', 'disney', 'prime video']],
  ['compras', ['shopping', 'clothing', 'electronics', 'bookstore', 'kids and toys', 'sports goods', 'amazon', 'mercado livre', 'mercadolivre', 'shopee', 'magalu', 'magazine', 'loja']],
];
const REGRAS_ENTRADA = [
  ['salario', ['salary', 'salario', 'folha', 'proventos']],
  ['extra', ['cashback', 'non-recurring income', 'bonus', 'reembolso', 'estorno']],
];

// Movimentos que não devem contar como gasto/entrada (já contados de outro jeito).
const FATURA = ['credit card payment', 'pagamento de fatura', 'pagto fatura', 'pag fatura', 'pagamento fatura', 'pgto fatura', 'fatura cartao'];
const ENTRE_CONTAS = ['same person transfer', 'transferencia entre contas', 'mesma titularidade', 'investment', 'aplicacao', 'resgate', 'poupanca'];

const contem = (texto, palavras) => palavras.some((p) => texto.includes(p));
const textoBusca = (t) => ` ${semAcento(t.categoriaBanco)} ${semAcento(t.descricao)} `;
const categoriaExiste = (dados, id, tipo) => dados.categorias.some((c) => c.id === id && c.tipo === tipo);

function distanciaDias(a, b) {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;
}

/** Categoria sugerida: primeiro a que você já usou para a mesma descrição; depois palavras-chave. */
export function sugerirCategoria(dados, t) {
  const alvo = normalizarDescricao(t.descricao);
  if (alvo) {
    const anteriores = [...dados.lancamentos, ...dados.comprasCartao.map((c) => ({ ...c, tipo: 'gasto' }))]
      .filter((x) => x.tipo === t.tipo && normalizarDescricao(x.descricao) === alvo);
    for (let i = anteriores.length - 1; i >= 0; i--) {
      if (categoriaExiste(dados, anteriores[i].categoriaId, t.tipo)) return anteriores[i].categoriaId;
    }
  }
  const texto = textoBusca(t);
  for (const [id, palavras] of t.tipo === 'entrada' ? REGRAS_ENTRADA : REGRAS_GASTO) {
    if (contem(texto, palavras) && categoriaExiste(dados, id, t.tipo)) return id;
  }
  const padrao = t.tipo === 'entrada' ? 'outros-entrada' : 'outros-gasto';
  if (categoriaExiste(dados, padrao, t.tipo)) return padrao;
  return dados.categorias.find((c) => c.tipo === t.tipo)?.id ?? null;
}

/** Confere o formato de uma transação vinda do servidor. */
export function transacaoValida(t) {
  if (!t || typeof t !== 'object') return false;
  if (typeof t.id !== 'string' || !t.id || t.id.length > 120) return false;
  if (!['conta', 'cartao'].includes(t.conta) || !['gasto', 'entrada'].includes(t.tipo)) return false;
  if (!dataValida(t.data) || !Number.isSafeInteger(t.valor) || t.valor <= 0) return false;
  if (typeof t.descricao !== 'string') return false;
  if (t.cartao != null) {
    const c = t.cartao;
    if (typeof c !== 'object') return false;
    if (c.mesFatura != null && !mesValido(c.mesFatura)) return false;
    if (!Number.isInteger(c.parcela) || !Number.isInteger(c.totalParcelas)) return false;
    if (c.totalParcelas < 1 || c.totalParcelas > 60 || c.parcela < 1 || c.parcela > c.totalParcelas) return false;
  }
  return true;
}

/** Mês da fatura da transação de cartão: o que o banco informou, ou o próximo vencimento a partir da data. */
export function mesFaturaDe(dados, t) {
  return t.cartao?.mesFatura ?? proximoVencimento(t.data, dados.cartao.diaVencimento);
}

/** A compra parcelada já existe no app (lançada à mão ou importada antes)? */
function compraJaExiste(dados, t) {
  const c = t.cartao;
  if (!c || c.totalParcelas < 2) return null;
  const alvo = normalizarDescricao(t.descricao);
  const mes = mesFaturaDe(dados, t);
  return dados.comprasCartao.find((x) => (x.forma ?? 'cartao') === 'cartao'
    && x.parcelas === c.totalParcelas
    && normalizarDescricao(x.descricao) === alvo
    && somarMeses(x.primeiraParcela, c.parcela - 1) === mes) ?? null;
}

/** Conta fixa cadastrada que essa transação provavelmente é (o app já conta as fixas todo mês). */
function contaFixaParecida(dados, t) {
  if (t.conta !== 'conta') return null;
  const mes = mesDe(t.data);
  const dia = Number(t.data.slice(8, 10));
  return dados.fixas.find((f) => f.tipo === t.tipo
    && f.inicio <= mes && (f.fim == null || f.fim >= mes)
    && Math.abs(f.valor - t.valor) <= Math.max(100, Math.round(f.valor * 0.05))
    && Math.min(Math.abs(f.dia - dia), 31 - Math.abs(f.dia - dia)) <= 5) ?? null;
}

/** Algo lançado à mão (não importado) com mesmo valor e data próxima. `usados` evita casar duas vezes. */
function lancadoAMao(dados, t, usados) {
  const perto = (data) => distanciaDias(data, t.data) <= DIAS_DUPLICADO;
  const l = dados.lancamentos.find((x) => !x.importado && !usados.has(x.id)
    && x.tipo === t.tipo && x.valor === t.valor && perto(x.data));
  if (l) return l;
  if (t.tipo !== 'gasto') return null;
  const n = t.cartao?.totalParcelas ?? 1;
  const dataCompra = dataValida(t.cartao?.dataCompra) ? t.cartao.dataCompra : t.data;
  return dados.comprasCartao.find((x) => !x.importado && !usados.has(x.id)
    && x.parcelas === n && Math.abs(Math.round(x.valorTotal / n) - t.valor) <= n
    && distanciaDias(x.dataCompra, dataCompra) <= DIAS_DUPLICADO) ?? null;
}

const ddmm = (data) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;

/** Por que a transação vem desmarcada (ou null, se deve entrar). */
export function motivoParaNaoIncluir(dados, t, usados = new Set()) {
  const texto = textoBusca(t);
  if (t.pendente) return 'Ainda pendente no banco. Ela aparece de novo quando for confirmada.';
  if (t.conta === 'cartao' && t.tipo === 'entrada') return 'Crédito no cartão (pagamento da fatura ou estorno).';
  if (t.conta === 'conta' && contem(texto, FATURA)) return 'Pagamento da fatura: as compras do cartão entram uma a uma.';
  if (contem(texto, ENTRE_CONTAS)) return 'Transferência entre suas contas ou investimento.';
  const fixa = contaFixaParecida(dados, t);
  if (fixa) return `Parece a conta fixa "${fixa.descricao}", que o app já conta todo mês.`;
  const manual = lancadoAMao(dados, t, usados);
  if (manual) {
    usados.add(manual.id);
    return `Parece que você já lançou isso à mão (${ddmm(manual.data ?? manual.dataCompra)}).`;
  }
  return null;
}

/**
 * Lista para revisar: só o que ainda não foi importado nem descartado.
 * Parcelas seguintes de uma compra que o app já tem somem: o app já gera todas as parcelas.
 * Cada item: { transacao, incluir, motivo, categoriaId, pendente }. Mais recentes primeiro.
 */
export function prepararImportacao(dados, transacoes) {
  const vistos = new Set(dados.banco?.importados ?? []);
  const compras = new Set(dados.banco?.compras ?? []);
  const comprasNaLista = new Set();
  const usados = new Set();
  const lista = [];
  const ordenadas = transacoes.filter(transacaoValida)
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  for (const t of ordenadas) {
    if (vistos.has(t.id)) continue;
    const idCompra = t.cartao?.totalParcelas > 1 ? t.cartao.idCompra : null;
    if (idCompra && (compras.has(idCompra) || comprasNaLista.has(idCompra))) continue;
    if (!t.pendente && compraJaExiste(dados, t)) continue;
    if (idCompra) comprasNaLista.add(idCompra);
    const motivo = motivoParaNaoIncluir(dados, t, usados);
    lista.push({
      transacao: t, incluir: motivo === null, motivo, pendente: Boolean(t.pendente),
      categoriaId: sugerirCategoria(dados, t),
    });
  }
  return lista.reverse();
}

function guardar(lista, novos) {
  const juntos = [...new Set([...lista, ...novos])];
  return juntos.slice(Math.max(0, juntos.length - MAX_IDS_BANCO));
}

/**
 * Aplica a revisão. As marcadas viram lançamentos (conta) ou compras no cartão (com todas as parcelas).
 * Todas as revisadas, marcadas ou não, ficam guardadas para não aparecerem de novo; as pendentes não
 * (voltam quando o banco confirmar). Devolve quantas entraram.
 */
export function aplicarImportacao(dados, revisadas, gerarId, agoraIso) {
  const ids = [];
  const idsCompra = [];
  let entraram = 0;
  for (const r of revisadas) {
    const t = r.transacao;
    if (r.pendente || t.pendente) continue;
    ids.push(t.id);
    if (t.cartao?.totalParcelas > 1 && t.cartao.idCompra) idsCompra.push(t.cartao.idCompra);
    if (!r.incluir || !categoriaExiste(dados, r.categoriaId, t.tipo)) continue;
    const descricao = t.descricao.trim().slice(0, 80);
    if (t.conta === 'cartao' && t.tipo === 'gasto') {
      const c = t.cartao ?? { parcela: 1, totalParcelas: 1 };
      const n = c.totalParcelas;
      const nome = n > 1 ? semMarcaDeParcela(descricao) : descricao;
      const valorTotal = Number.isSafeInteger(c.valorTotal) && c.valorTotal >= n ? c.valorTotal : t.valor * n;
      dados.comprasCartao.push({
        id: gerarId(), valorTotal, parcelas: n,
        primeiraParcela: somarMeses(mesFaturaDe(dados, t), -(c.parcela - 1)),
        dataCompra: dataValida(c.dataCompra) ? c.dataCompra : t.data,
        categoriaId: r.categoriaId, descricao: nome, forma: 'cartao', dia: null, importado: true,
      });
    } else {
      dados.lancamentos.push({
        id: gerarId(), tipo: t.tipo, valor: t.valor, data: t.data,
        categoriaId: r.categoriaId, descricao, importado: true,
      });
    }
    entraram++;
  }
  const banco = dados.banco ?? { importados: [], compras: [], ultimaBusca: null };
  dados.banco = {
    importados: guardar(banco.importados, ids),
    compras: guardar(banco.compras, idsCompra),
    ultimaBusca: agoraIso,
  };
  return entraram;
}

/** A partir de que dia buscar: 7 dias antes da última busca (pega o que o banco confirmou atrasado), ou 30 dias. */
export function buscarDesde(dados, hoje) {
  const base = dados.banco?.ultimaBusca?.slice(0, 10);
  if (base && dataValida(base) && base <= hoje) return somarDias(base, -7);
  return somarDias(hoje, -30);
}
