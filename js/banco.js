// Importação do banco (Open Finance via Pluggy, pelo servidor intermediário). Regras puras, testadas.
//
// O servidor devolve transações já no formato do app ("transação do banco"):
//   { id, conta: 'conta' | 'cartao', contaNome, data: 'AAAA-MM-DD', descricao, valor (centavos > 0),
//     tipo: 'gasto' | 'entrada', categoriaBanco: texto | null, pendente: boolean,
//     cartao?: { mesFatura: 'AAAA-MM' | null, parcela, totalParcelas, valorTotal | null,
//                dataCompra | null, idCompra | null } }
// Nada aqui acessa rede, tela ou armazenamento.

import { somarMeses, somarDias, dataValida, mesValido, mesDe, dataNoMes } from './datas.js';
import { proximoVencimento, saldoEm, movimentos, valorParcelas } from './calculos.js';

export { MAX_IDS_BANCO as MAX_IDS_GUARDADOS } from './dados.js';
import { MAX_IDS_BANCO } from './dados.js';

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
  if ((t.cartao?.totalParcelas ?? 1) > 1) return null;
  return fixaDoMovimento(dados, { tipo: t.tipo, valor: t.valor, data: t.data });
}

function fixaDoMovimento(dados, m) {
  const mes = mesDe(m.data);
  const dia = Number(m.data.slice(8, 10));
  return dados.fixas.find((f) => f.tipo === m.tipo
    && f.inicio <= mes && (f.fim == null || f.fim >= mes)
    && Math.abs(f.valor - m.valor) <= Math.max(100, Math.round(f.valor * 0.05))
    && Math.min(Math.abs(f.dia - dia), 31 - Math.abs(f.dia - dia)) <= 5) ?? null;
}

// ---------- conferência: o que você lançou × o que saiu no banco ----------

const DIAS_CONFERENCIA = 5;

/** Resumo comparável de um movimento: tipo, valor (da parcela), data (da compra), nº de parcelas e descrição. */
function fichaDaTransacao(t) {
  const n = t.cartao?.totalParcelas ?? 1;
  const dataCompra = dataValida(t.cartao?.dataCompra) ? t.cartao.dataCompra : t.data;
  return { tipo: t.tipo, valor: t.valor, data: n > 1 ? dataCompra : t.data, parcelas: n, descricao: t.descricao };
}

function fichaDoRegistro(lista, obj) {
  if (lista === 'lancamentos') {
    return { tipo: obj.tipo, valor: obj.valor, data: obj.data, parcelas: 1, descricao: obj.descricao };
  }
  return {
    tipo: 'gasto', valor: Math.round(obj.valorTotal / obj.parcelas), data: obj.dataCompra,
    parcelas: obj.parcelas, descricao: obj.descricao,
  };
}

const palavras = (t) => new Set(normalizarDescricao(t).split(' ').filter((p) => p.length >= 4));

/**
 * Quão parecidos são dois movimentos (menor = mais parecido), ou null se não podem ser o mesmo:
 * mesmo tipo e nº de parcelas, valor a até 5% (ou R$ 1) e data a até 5 dias.
 */
export function pontuacao(a, b) {
  if (a.tipo !== b.tipo || a.parcelas !== b.parcelas) return null;
  const maior = Math.max(a.valor, b.valor);
  const dif = Math.abs(a.valor - b.valor);
  if (dif > Math.max(100, Math.round(maior * 0.05))) return null;
  const dias = distanciaDias(a.data, b.data);
  if (dias > DIAS_CONFERENCIA) return null;
  const pa = palavras(a.descricao);
  const comum = [...palavras(b.descricao)].some((p) => pa.has(p));
  return (dif / maior) * 20 + dias - (comum ? 1 : 0);
}

const lancadoPorVoce = (x) => !x.importado && !x.confirmado;

function registrosAMao(dados) {
  return [
    ...dados.lancamentos.filter(lancadoPorVoce).map((obj) => ({ lista: 'lancamentos', obj })),
    ...dados.comprasCartao.filter((c) => lancadoPorVoce(c) && (c.forma ?? 'cartao') === 'cartao')
      .map((obj) => ({ lista: 'comprasCartao', obj })),
  ];
}

/** O lançamento seu (ainda não confirmado) que mais parece a transação do banco. */
function lancamentoParecido(dados, t, usados) {
  const ficha = fichaDaTransacao(t);
  let melhor = null;
  for (const r of registrosAMao(dados)) {
    if (usados.has(r.obj.id)) continue;
    const p = pontuacao(ficha, fichaDoRegistro(r.lista, r.obj));
    if (p != null && (!melhor || p < melhor.p)) melhor = { ...r, p };
  }
  return melhor;
}

// ---------- parcelas fora do cartão (ex.: dívida paga por Pix em parcelas) ----------

/**
 * Parcelas das suas compras parceladas fora do cartão que ainda não têm pagamento confirmado pelo banco:
 * { compra, mes, n, data (prevista), valor, chave }.
 */
export function parcelasEmAberto(dados) {
  const lista = [];
  for (const c of dados.comprasCartao) {
    if (c.forma !== 'outro' || c.importado) continue;
    const pagos = new Set((c.pagamentos ?? []).map((p) => p.mes));
    valorParcelas(c.valorTotal, c.parcelas).forEach((valor, i) => {
      const mes = somarMeses(c.primeiraParcela, i);
      if (pagos.has(mes)) return;
      lista.push({ compra: c, mes, n: i + 1, data: dataNoMes(mes, c.dia), valor, chave: `parcela:${c.id}:${mes}` });
    });
  }
  return lista;
}

/** Parcela em aberto que mais parece o pagamento (valor a até 5% ou R$ 1; até 5 dias, ou 10 se o nome bate). */
function parcelaParecida(dados, ficha, usadas) {
  if (ficha.tipo !== 'gasto' || ficha.parcelas !== 1) return null;
  const pf = palavras(ficha.descricao);
  let melhor = null;
  for (const p of parcelasEmAberto(dados)) {
    if (usadas.has(p.chave)) continue;
    const maior = Math.max(p.valor, ficha.valor);
    const dif = Math.abs(p.valor - ficha.valor);
    if (dif > Math.max(100, Math.round(maior * 0.05))) continue;
    const comum = [...palavras(p.compra.descricao)].some((x) => pf.has(x));
    const dias = distanciaDias(p.data, ficha.data);
    if (dias > (comum ? 10 : DIAS_CONFERENCIA)) continue;
    const pontos = (dif / maior) * 20 + dias - (comum ? 1 : 0);
    if (!melhor || pontos < melhor.p) melhor = { ...p, p: pontos };
  }
  return melhor;
}

const resumoParcela = (p) => ({
  compraId: p.compra.id, mes: p.mes, n: p.n, total: p.compra.parcelas, descricao: p.compra.descricao,
  valor: p.valor, data: p.data, chave: p.chave,
});

/** Marca a parcela do mês como paga, com a data e o valor do banco. */
export function registrarPagamento(dados, compraId, mes, data, valor) {
  const c = dados.comprasCartao.find((x) => x.id === compraId);
  if (!c) return false;
  c.pagamentos = [...(c.pagamentos ?? []).filter((p) => p.mes !== mes), { mes, data, valor }]
    .sort((a, b) => (a.mes < b.mes ? -1 : 1));
  return true;
}

/**
 * Compra no cartão ainda pendente (fatura em aberto): entra mesmo assim, marcada `pendente`, para a fatura
 * ficar certa. Quando o banco confirmar, a compra é atualizada sem duplicar.
 */
const compraPendente = (t) => Boolean(t.pendente) && t.conta === 'cartao' && t.tipo === 'gasto';

/** Compras do cartão que entraram pendentes e ainda esperam a confirmação do banco. */
function comprasPendentes(dados) {
  return dados.comprasCartao.filter((c) => c.pendente === true).map((obj) => ({ lista: 'comprasCartao', obj }));
}

/** A compra pendente (já no app) que essa transação confirmada é. */
function pendenteParecida(dados, t, usados) {
  if (t.pendente || t.conta !== 'cartao' || t.tipo !== 'gasto') return null;
  const ficha = fichaDaTransacao(t);
  let melhor = null;
  for (const r of comprasPendentes(dados)) {
    if (usados.has(r.obj.id)) continue;
    const p = pontuacao(ficha, fichaDoRegistro(r.lista, r.obj));
    if (p != null && (!melhor || p < melhor.p)) melhor = { ...r, p };
  }
  return melhor;
}

/** Por que a transação fica fora (ou null). Pendentes (fora do cartão), fatura, crédito no cartão e transferências. */
export function motivoParaNaoIncluir(dados, t) {
  const texto = textoBusca(t);
  if (t.pendente && !compraPendente(t)) return 'Ainda pendente no banco. Ela aparece de novo quando for confirmada.';
  if (t.conta === 'cartao' && t.tipo === 'entrada') return 'Crédito no cartão (pagamento da fatura ou estorno).';
  if (t.conta === 'conta' && contem(texto, FATURA)) return 'Pagamento da fatura: as compras do cartão entram uma a uma.';
  if (contem(texto, ENTRE_CONTAS)) return 'Transferência entre suas contas ou investimento.';
  return null;
}

/**
 * Lista para revisar: só o que ainda não foi importado nem descartado.
 * Parcelas seguintes de uma compra que o app já tem somem: o app já gera todas as parcelas.
 * Cada item: { transacao, incluir, motivo, categoriaId, pendente, par?, fixa? }. Mais recentes primeiro.
 * - `par`: um lançamento seu que a transação confirma. Marcado = juntar (fica o seu, com valor e data do banco);
 *   desmarcado = são coisas diferentes, e a transação entra como nova.
 * - `fixa`: uma conta fixa que a transação confirma. Marcado = é a fixa (nada novo entra); desmarcado = entra como nova.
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
    if (compraJaExiste(dados, t)) continue;
    if (idCompra) comprasNaLista.add(idCompra);
    const item = {
      transacao: t, incluir: true, motivo: motivoParaNaoIncluir(dados, t),
      // `pendente` = não dá para importar agora (compra pendente no cartão entra, as outras pendentes não).
      pendente: Boolean(t.pendente) && !compraPendente(t),
      categoriaId: sugerirCategoria(dados, t),
    };
    const jaPendente = item.motivo ? null : pendenteParecida(dados, t, usados);
    if (item.motivo) {
      item.incluir = false;
    } else if (jaPendente) {
      // Compra que entrou pendente e agora o banco confirmou: só atualiza, sem perguntar.
      usados.add(jaPendente.obj.id);
      item.atualiza = jaPendente.obj.id;
      if (categoriaExiste(dados, jaPendente.obj.categoriaId, t.tipo)) item.categoriaId = jaPendente.obj.categoriaId;
    } else {
      const fixa = contaFixaParecida(dados, t);
      let par = fixa ? null : lancamentoParecido(dados, t, usados);
      const parcela = fixa || t.conta !== 'conta' ? null : parcelaParecida(dados, fichaDaTransacao(t), usados);
      if (parcela && (!par || parcela.p < par.p)) par = null;
      if (fixa) {
        item.fixa = { id: fixa.id, descricao: fixa.descricao, valor: fixa.valor };
      } else if (par) {
        usados.add(par.obj.id);
        item.par = {
          lista: par.lista, id: par.obj.id, descricao: par.obj.descricao,
          valor: par.lista === 'lancamentos' ? par.obj.valor : par.obj.valorTotal,
          data: par.lista === 'lancamentos' ? par.obj.data : par.obj.dataCompra,
          parcelas: par.lista === 'lancamentos' ? 1 : par.obj.parcelas,
        };
        if (categoriaExiste(dados, par.obj.categoriaId, t.tipo)) item.categoriaId = par.obj.categoriaId;
      } else if (parcela) {
        usados.add(parcela.chave);
        item.parcela = resumoParcela(parcela);
        if (categoriaExiste(dados, parcela.compra.categoriaId, t.tipo)) item.categoriaId = parcela.compra.categoriaId;
      }
    }
    lista.push(item);
  }
  return lista.reverse();
}

function guardar(lista, novos) {
  const juntos = [...new Set([...lista, ...novos])];
  return juntos.slice(Math.max(0, juntos.length - MAX_IDS_BANCO));
}

/** Registro do app no formato que o banco informou (lançamento na conta, compra no cartão). */
function registroDoBanco(dados, t, categoriaId, descricaoBanco) {
  if (t.conta === 'cartao' && t.tipo === 'gasto') {
    const c = t.cartao ?? { parcela: 1, totalParcelas: 1 };
    const n = c.totalParcelas;
    const valorTotal = Number.isSafeInteger(c.valorTotal) && c.valorTotal >= n ? c.valorTotal : t.valor * n;
    return {
      lista: 'comprasCartao',
      obj: {
        valorTotal, parcelas: n, primeiraParcela: somarMeses(mesFaturaDe(dados, t), -(c.parcela - 1)),
        dataCompra: dataValida(c.dataCompra) ? c.dataCompra : t.data,
        categoriaId, descricao: n > 1 ? semMarcaDeParcela(descricaoBanco) : descricaoBanco, forma: 'cartao', dia: null,
      },
    };
  }
  return { lista: 'lancamentos', obj: { tipo: t.tipo, valor: t.valor, data: t.data, categoriaId, descricao: descricaoBanco } };
}

function remover(dados, id) {
  dados.lancamentos = dados.lancamentos.filter((x) => x.id !== id);
  dados.comprasCartao = dados.comprasCartao.filter((x) => x.id !== id);
}

function estadoBanco(dados) {
  const b = dados.banco ?? {};
  return {
    importados: b.importados ?? [], compras: b.compras ?? [], diferentes: b.diferentes ?? [],
    ultimaBusca: b.ultimaBusca ?? null, cartoes: b.cartoes ?? [], cartoesEm: b.cartoesEm ?? null,
    contas: b.contas ?? [], contasEm: b.contasEm ?? null,
  };
}

/** Guarda o saldo das contas como o banco informou ({ nome, saldo } em centavos). Devolve true se guardou. */
export function atualizarContas(dados, contas, agoraIso) {
  const validas = (Array.isArray(contas) ? contas : [])
    .filter((c) => c && typeof c === 'object' && typeof c.nome === 'string' && Number.isSafeInteger(c.saldo))
    .slice(0, 5).map((c) => ({ nome: c.nome.slice(0, 60), saldo: c.saldo }));
  if (!validas.length) return false;
  dados.banco = { ...estadoBanco(dados), contas: validas, contasEm: agoraIso };
  return true;
}

function dataLocalDe(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const dois = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

/**
 * Saldo no banco × saldo no app, se a última busca foi hoje: { banco, app, diferenca, em } (centavos).
 * Null se não há saldo do banco de hoje.
 */
export function comparacaoSaldo(dados, hoje) {
  const contas = dados.banco?.contas ?? [];
  const em = dados.banco?.contasEm;
  if (!contas.length || !em || dataLocalDe(em) !== hoje) return null;
  const banco = contas.reduce((s, c) => s + c.saldo, 0);
  const app = saldoEm(dados, hoje);
  return { banco, app, diferenca: banco - app, em };
}

/**
 * Acerta o saldo do app para ficar igual ao do banco hoje, mexendo só no saldo inicial
 * (os lançamentos ficam como estão). Sem saldo inicial, ele passa a valer a partir de hoje.
 */
export function acertarSaldo(dados, saldoBanco, hoje) {
  if (dados.saldoInicial) {
    dados.saldoInicial = { ...dados.saldoInicial, valor: dados.saldoInicial.valor + saldoBanco - saldoEm(dados, hoje) };
    return;
  }
  const deHoje = movimentos(dados, hoje, hoje).reduce((s, m) => s + (m.tipo === 'entrada' ? m.valor : -m.valor), 0);
  dados.saldoInicial = { valor: saldoBanco - deHoje, data: hoje };
}

const centavosOuNull = (x) => (Number.isSafeInteger(x) ? x : null);

/** Totais das faturas fechadas ({ mes, total }), só os válidos, até 6. */
function faturasValidas(lista) {
  return (Array.isArray(lista) ? lista : [])
    .filter((f) => f && typeof f === 'object' && mesValido(f.mes) && Number.isSafeInteger(f.total))
    .slice(0, 6).map((f) => ({ mes: f.mes, total: f.total, ...(dataValida(f.pagaEm) ? { pagaEm: f.pagaEm } : {}) }));
}

/** Confere um resumo de cartão vindo do servidor. */
export function cartaoValido(c) {
  if (!c || typeof c !== 'object' || typeof c.nome !== 'string') return false;
  const ok = (x) => x == null || Number.isSafeInteger(x);
  return ok(c.limite) && ok(c.disponivel) && ok(c.fatura) && (c.vencimento == null || dataValida(c.vencimento))
    && (c.limite != null || c.disponivel != null);
}

/**
 * Guarda o limite dos cartões como o banco informou. Com um cartão só, o limite e o dia de vencimento
 * do app passam a ser os do banco. Devolve true se mudou algo.
 */
export function atualizarCartoes(dados, cartoes, agoraIso) {
  const validos = (Array.isArray(cartoes) ? cartoes : []).filter(cartaoValido).slice(0, 5).map((c) => ({
    nome: c.nome.slice(0, 60), limite: centavosOuNull(c.limite), disponivel: centavosOuNull(c.disponivel),
    fatura: centavosOuNull(c.fatura), vencimento: c.vencimento ?? null, faturas: faturasValidas(c.faturas),
  }));
  if (!validos.length) return false;
  dados.banco = { ...estadoBanco(dados), cartoes: validos, cartoesEm: agoraIso };
  if (validos.length === 1) {
    const [c] = validos;
    if (c.limite > 0) dados.cartao.limite = c.limite;
    if (c.vencimento) dados.cartao.diaVencimento = Number(c.vencimento.slice(8, 10));
  }
  return true;
}

/**
 * Aplica a revisão. Novas viram lançamentos (conta) ou compras no cartão (com todas as parcelas).
 * Com `par` marcado, o lançamento seu é confirmado: fica a sua descrição e a categoria escolhida, com valor,
 * data e parcelas do banco, e a marca `confirmado`. Com `fixa` marcada, nada novo entra.
 * Todas as revisadas ficam guardadas para não aparecerem de novo; as pendentes não. Devolve
 * { novos, confirmados }.
 */
export function aplicarImportacao(dados, revisadas, gerarId, agoraIso) {
  const ids = [];
  const idsCompra = [];
  let novos = 0;
  let confirmados = 0;
  for (const r of revisadas) {
    const t = r.transacao;
    if (r.pendente || (t.pendente && !compraPendente(t))) continue;
    // Parcelada já é reconhecida pelo id da compra; a marca `pendente` serve para as compras à vista.
    const parceladaComId = t.cartao?.totalParcelas > 1 && Boolean(t.cartao.idCompra);
    const pend = compraPendente(t) && !parceladaComId ? { pendente: true } : {};
    ids.push(t.id);
    if (t.cartao?.totalParcelas > 1 && t.cartao.idCompra) idsCompra.push(t.cartao.idCompra);
    const antigo = r.atualiza ? dados.comprasCartao.find((x) => x.id === r.atualiza) : null;
    if (antigo) {
      // Compra pendente confirmada pelo banco: fica a sua descrição e categoria, com os dados do banco.
      const { obj } = registroDoBanco(dados, t, antigo.categoriaId, antigo.descricao);
      remover(dados, antigo.id);
      dados.comprasCartao.push({
        ...obj, id: antigo.id, descricao: antigo.descricao,
        ...(antigo.importado ? { importado: true } : {}), ...(antigo.confirmado ? { confirmado: true } : {}),
      });
      continue;
    }
    if (r.fixa && r.incluir) {
      confirmados++;
      continue;
    }
    if (r.parcela && r.incluir && registrarPagamento(dados, r.parcela.compraId, r.parcela.mes, t.data, t.valor)) {
      confirmados++;
      continue;
    }
    // Item sem par nem fixa desmarcado = descartado. Par, fixa ou parcela desmarcado = são diferentes: entra como novo.
    if (!r.par && !r.fixa && !r.parcela && !r.incluir) continue;
    if (!categoriaExiste(dados, r.categoriaId, t.tipo)) continue;
    const { lista, obj } = registroDoBanco(dados, t, r.categoriaId, t.descricao.trim().slice(0, 80));
    if (r.par && r.incluir) {
      remover(dados, r.par.id);
      dados[lista].push({ ...obj, id: r.par.id, descricao: r.par.descricao?.trim() || obj.descricao, confirmado: true, ...pend });
      confirmados++;
    } else {
      dados[lista].push({ ...obj, id: gerarId(), importado: true, ...pend });
      novos++;
    }
  }
  const banco = estadoBanco(dados);
  dados.banco = {
    ...banco,
    importados: guardar(banco.importados, ids),
    compras: guardar(banco.compras, idsCompra),
    ultimaBusca: agoraIso,
  };
  return { novos, confirmados };
}

// ---------- conferir o que já está no app (duplicados de importações anteriores) ----------

const chavePar = (a, b) => `${a}|${b}`;

/**
 * Pares "lançado por você × veio do banco" que parecem o mesmo movimento, e lançamentos do banco que
 * parecem uma conta fixa. Cada um: { chave, tipo: 'lancamento' | 'fixa', meu?, fixa?, banco }, onde
 * `meu` e `banco` são { lista, obj }. Cada registro entra em um par só (os mais parecidos primeiro).
 */
export function acharDuplicados(dados) {
  const diferentes = new Set(dados.banco?.diferentes ?? []);
  const doBanco = [
    ...dados.lancamentos.filter((x) => x.importado).map((obj) => ({ lista: 'lancamentos', obj })),
    ...dados.comprasCartao.filter((x) => x.importado).map((obj) => ({ lista: 'comprasCartao', obj })),
  ];
  const candidatos = [];
  for (const b of doBanco) {
    const fb = fichaDoRegistro(b.lista, b.obj);
    for (const m of registrosAMao(dados)) {
      const chave = chavePar(m.obj.id, b.obj.id);
      if (diferentes.has(chave)) continue;
      const p = pontuacao(fichaDoRegistro(m.lista, m.obj), fb);
      if (p != null) candidatos.push({ chave, tipo: 'lancamento', meu: m, banco: b, p });
    }
    if (fb.parcelas === 1) {
      const fixa = fixaDoMovimento(dados, fb);
      const chave = chavePar(`fixa:${fixa?.id}`, b.obj.id);
      if (fixa && !diferentes.has(chave)) candidatos.push({ chave, tipo: 'fixa', fixa, banco: b, p: 0.5 });
    }
    if (b.lista === 'lancamentos') {
      const ignorar = new Set([...diferentes].filter((k) => k.endsWith(`|${b.obj.id}`)).map((k) => k.split('|')[0]));
      const p = parcelaParecida(dados, fb, ignorar);
      if (p) candidatos.push({ chave: chavePar(p.chave, b.obj.id), tipo: 'parcela', parcela: resumoParcela(p), banco: b, p: p.p });
    }
  }
  candidatos.sort((a, b) => a.p - b.p);
  const usados = new Set();
  const pares = [];
  for (const c of candidatos) {
    const idMeu = c.meu?.obj.id ?? c.parcela?.chave;
    if (usados.has(c.banco.obj.id) || (idMeu && usados.has(idMeu))) continue;
    usados.add(c.banco.obj.id);
    if (idMeu) usados.add(idMeu);
    pares.push(c);
  }
  const dataDe = (r) => r.obj.data ?? r.obj.dataCompra;
  return pares.sort((a, b) => (dataDe(a.banco) < dataDe(b.banco) ? 1 : -1));
}

/**
 * Junta um par: fica o seu lançamento (descrição e categoria), com valor, data e parcelas do banco,
 * marcado como confirmado; o registro do banco sai. Par com conta fixa: o registro do banco sai (a fixa já conta).
 */
export function juntarPar(dados, par) {
  const b = par.banco.obj;
  if (par.tipo === 'fixa') {
    remover(dados, b.id);
    return;
  }
  if (par.tipo === 'parcela') {
    if (registrarPagamento(dados, par.parcela.compraId, par.parcela.mes, b.data, b.valor)) remover(dados, b.id);
    return;
  }
  const m = par.meu.obj;
  const novo = { ...b, id: m.id, categoriaId: m.categoriaId, descricao: m.descricao?.trim() || b.descricao, confirmado: true };
  delete novo.importado;
  remover(dados, b.id);
  remover(dados, m.id);
  dados[par.banco.lista].push(novo);
}

/** Marca o par como "são diferentes" para não sugerir de novo. */
export function marcarDiferentes(dados, par) {
  const banco = estadoBanco(dados);
  dados.banco = { ...banco, diferentes: guardar(banco.diferentes, [par.chave]) };
}

/**
 * Lançamentos seus (conta ou cartão) dos últimos 35 dias, com mais de 5 dias, que o banco ainda não confirmou.
 * Só faz sentido depois de alguma busca no banco. Quem já tem par com o banco (repetido) fica de fora.
 */
export function naoConfirmados(dados, hoje) {
  if (!dados.banco?.ultimaBusca) return [];
  const de = somarDias(hoje, -35);
  const ate = somarDias(hoje, -DIAS_CONFERENCIA);
  const dentro = (d) => d >= de && d <= ate;
  const comPar = new Set(acharDuplicados(dados).map((p) => p.meu?.obj.id ?? p.parcela?.chave).filter(Boolean));
  const parcelas = parcelasEmAberto(dados)
    .map((p) => ({ lista: 'parcela', obj: p.compra, data: p.data, parcela: resumoParcela(p) }))
    .filter((r) => !comPar.has(r.parcela.chave));
  return [
    ...registrosAMao(dados).filter((r) => (r.obj.forma ?? 'cartao') === 'cartao' || r.lista === 'lancamentos')
      .map((r) => ({ ...r, data: r.obj.data ?? r.obj.dataCompra })).filter((r) => !comPar.has(r.obj.id)),
    ...parcelas,
  ].filter((r) => dentro(r.data)).sort((a, b) => (a.data < b.data ? 1 : -1));
}

/** A partir de que dia buscar: 7 dias antes da última busca (pega o que o banco confirmou atrasado), ou 30 dias. */
export function buscarDesde(dados, hoje) {
  const base = dados.banco?.ultimaBusca?.slice(0, 10);
  if (base && dataValida(base) && base <= hoje) return somarDias(base, -7);
  return somarDias(hoje, -30);
}

// ---------- acertar tudo de uma vez ----------

/** Categoria "Outros" do tipo (ou a primeira do tipo), para o que veio do banco sem categoria sugerida. */
function categoriaPadrao(dados, tipo) {
  const doTipo = dados.categorias.filter((c) => c.tipo === tipo);
  return (doTipo.find((c) => c.id.startsWith('outros')) ?? doTipo[0])?.id ?? null;
}

/**
 * Acerta tudo com o banco, numa cópia dos dados (quem chama decide se salva):
 * 1) guarda limite do cartão e saldo da conta; 2) junta os repetidos que já existem;
 * 3) importa o que falta: o que bate com um lançamento, parcela ou conta fixa seu confirma o seu, o resto entra
 *    como novo (categoria sugerida, ou "Outros"); 4) deixa o saldo de hoje igual ao do banco.
 * `resposta` = corpo de /transacoes. Devolve { juntados, confirmados, novos, saldoAntes, saldoBanco, semBanco }.
 */
export function acertarTudo(dados, resposta, hoje, agoraIso, gerarId) {
  atualizarCartoes(dados, resposta?.cartoes, agoraIso);
  atualizarContas(dados, resposta?.contas, agoraIso);
  let juntados = 0;
  for (let rodada = 0; rodada < 5; rodada++) {
    const pares = acharDuplicados(dados);
    if (!pares.length) break;
    for (const par of pares) juntarPar(dados, par);
    juntados += pares.length;
  }
  const transacoes = Array.isArray(resposta?.transacoes) ? resposta.transacoes : [];
  const lista = prepararImportacao(dados, transacoes);
  for (const r of lista) {
    if (r.incluir && !categoriaExiste(dados, r.categoriaId, r.transacao.tipo)) r.categoriaId = categoriaPadrao(dados, r.transacao.tipo);
  }
  const { novos, confirmados } = aplicarImportacao(dados, lista, gerarId, agoraIso);
  const comparacao = comparacaoSaldo(dados, hoje);
  if (comparacao && comparacao.diferenca !== 0) acertarSaldo(dados, comparacao.banco, hoje);
  return {
    juntados, confirmados, novos,
    saldoAntes: comparacao?.app ?? null, saldoBanco: comparacao?.banco ?? null,
    semBanco: naoConfirmados(dados, hoje).length,
  };
}

// ---------- recomeçar só com o banco ----------

/**
 * Apaga todos os lançamentos e compras (seus e os importados antes) e traz de novo só o que está no banco
 * (últimos 90 dias), com o saldo de hoje igual ao do banco. Categorias, cartão e previsão ficam. Contas fixas
 * são apagadas também, a não ser com `manterFixas`. Mexe em `dados` (use uma cópia). Devolve
 * { apagados, trazidos, fixasApagadas, saldoBanco }.
 */
export function recomecarPeloBanco(dados, resposta, hoje, agoraIso, gerarId, { manterFixas = false } = {}) {
  const apagados = dados.lancamentos.length + dados.comprasCartao.length;
  const seus = dados.lancamentos.filter((x) => !x.importado).length + dados.comprasCartao.filter((x) => !x.importado).length;
  const fixasApagadas = manterFixas ? 0 : dados.fixas.length;
  dados.lancamentos = [];
  dados.comprasCartao = [];
  if (!manterFixas) dados.fixas = [];
  dados.banco = {
    ...estadoBanco(dados), importados: [], compras: [], diferentes: [], ultimaBusca: null,
  };
  atualizarCartoes(dados, resposta?.cartoes, agoraIso);
  atualizarContas(dados, resposta?.contas, agoraIso);

  const transacoes = Array.isArray(resposta?.transacoes) ? resposta.transacoes : [];
  const lista = prepararImportacao(dados, transacoes);
  for (const r of lista) {
    if (r.incluir && !categoriaExiste(dados, r.categoriaId, r.transacao.tipo)) r.categoriaId = categoriaPadrao(dados, r.transacao.tipo);
  }
  const { novos } = aplicarImportacao(dados, lista, gerarId, agoraIso);

  // Saldo: começa no primeiro dia buscado, com o valor que deixa o saldo de hoje igual ao do banco.
  const desde = typeof resposta?.desde === 'string' && dataValida(resposta.desde) && resposta.desde <= hoje
    ? resposta.desde : somarDias(hoje, -90);
  const comparacao = comparacaoSaldo(dados, hoje);
  if (comparacao) {
    dados.saldoInicial = { valor: 0, data: desde };
    acertarSaldo(dados, comparacao.banco, hoje);
  }
  return { apagados, seus, trazidos: novos, fixasApagadas, saldoBanco: comparacao?.banco ?? null };
}

/**
 * Deixa o saldo de hoje igual ao do banco, se a última busca (de hoje) trouxe o saldo da conta.
 * Chamado sempre depois de salvar uma busca: o saldo do app nunca fica diferente do banco. Devolve true se mudou.
 */
export function saldoIgualAoBanco(dados, hoje) {
  const c = comparacaoSaldo(dados, hoje);
  if (!c || c.diferenca === 0) return false;
  acertarSaldo(dados, c.banco, hoje);
  return true;
}
