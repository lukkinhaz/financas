// Regras puras da versão 1.2: sobra do mês com estimativa do dia a dia, fatura e limite do cartão,
// vencimentos próximos, gastos por categoria e sugestões de lançamento.
// Não acessa tela nem armazenamento. Valores em centavos; datas 'AAAA-MM-DD'; meses 'AAAA-MM'.

import { movimentos, resumoMes, previsao } from './calculos.js';
import { mesDe, somarMeses, somarDias, inicioDoMes, fimDoMes } from './datas.js';

const soma = (lista) => lista.reduce((t, m) => t + m.valor, 0);
const ehCartao = (m) => m.origem === 'parcela' && (m.forma ?? 'cartao') === 'cartao';

/**
 * Média mensal dos gastos lançados à mão (o "dia a dia": não conta contas fixas nem parcelas).
 * Usa até `qtd` meses completos antes do mês de hoje, a partir do mês do primeiro lançamento.
 * Devolve { valor, meses } ou null se não houver nenhum mês completo para medir.
 */
export function mediaDiaADia(dados, hoje, qtd = 3) {
  const mesAtual = mesDe(hoje);
  const primeiro = dados.lancamentos.reduce((p, l) => (p === null || l.data < p ? l.data : p), null);
  if (primeiro === null) return null;
  const meses = [];
  for (let m = somarMeses(mesAtual, -1); meses.length < qtd && m >= mesDe(primeiro); m = somarMeses(m, -1)) {
    meses.unshift(m);
  }
  if (meses.length === 0) return null;
  const total = dados.lancamentos
    .filter((l) => l.tipo === 'gasto' && mesDe(l.data) >= meses[0] && mesDe(l.data) <= meses[meses.length - 1])
    .reduce((t, l) => t + l.valor, 0);
  return { valor: Math.round(total / meses.length), meses };
}

/**
 * Quanto se espera gastar por mês no dia a dia, conforme a escolha em Ajustes.
 * modo 'auto' = média; 'fixo' = valor informado; 'nenhum' = não estimar.
 */
export function estimativaMensal(dados, hoje) {
  const config = dados.estimativa ?? { modo: 'auto', valor: null };
  if (config.modo === 'nenhum') return { modo: 'nenhum', valor: 0, meses: [] };
  if (config.modo === 'fixo') return { modo: 'fixo', valor: config.valor, meses: [] };
  const media = mediaDiaADia(dados, hoje);
  return { modo: 'auto', valor: media?.valor ?? 0, meses: media?.meses ?? [], semHistorico: media === null };
}

/** Separa os movimentos de um mês nas partes da conta "quanto sobra". */
export function partesDoMes(movs) {
  const gastos = movs.filter((m) => m.tipo === 'gasto');
  return {
    entradas: soma(movs.filter((m) => m.tipo === 'entrada')),
    fixas: soma(gastos.filter((m) => m.origem === 'fixa')),
    cartao: soma(gastos.filter(ehCartao)),
    outrasParcelas: soma(gastos.filter((m) => m.origem === 'parcela' && !ehCartao(m))),
    lancados: soma(gastos.filter((m) => m.origem === 'lancamento')),
  };
}

/**
 * Sobra de cada mês, a partir do mês de hoje.
 * - A conta usa o mês inteiro: entradas − contas fixas − cartão − outras parcelas − gastos lançados − estimativa.
 * - A estimativa cobre só o que ainda não foi lançado: estimativa − gastos lançados no mês (nunca menos que zero).
 * - saldoPrevisto = saldo no fim do mês (regra de sempre) − estimativas acumuladas até aquele mês.
 */
export function projecao(dados, hoje, qtd = 6) {
  const est = estimativaMensal(dados, hoje);
  let acumulado = 0;
  return previsao(dados, mesDe(hoje), qtd).map((p) => {
    const partes = partesDoMes(resumoMes(dados, p.mes).movimentos);
    const estimado = Math.max(0, est.valor - partes.lancados);
    acumulado += estimado;
    const sobra = partes.entradas - partes.fixas - partes.cartao - partes.outrasParcelas - partes.lancados - estimado;
    return { mes: p.mes, ...partes, estimado, sobra, saldoPrevisto: p.saldoFim - acumulado };
  });
}

/** Parcelas que caem na fatura do cartão de um mês. */
export function faturaDoMes(dados, mes) {
  const itens = resumoMes(dados, mes).movimentos.filter(ehCartao);
  return { mes, total: soma(itens), itens };
}

/** Limite do cartão: usado = parcelas no cartão que vencem de hoje em diante. */
export function limiteCartao(dados, hoje) {
  const ultimoMes = dados.comprasCartao.reduce((u, c) => {
    const fim = somarMeses(c.primeiraParcela, c.parcelas - 1);
    return fim > u ? fim : u;
  }, mesDe(hoje));
  const usado = soma(movimentos(dados, hoje, fimDoMes(ultimoMes)).filter(ehCartao));
  const limite = dados.cartao.limite ?? null;
  return { usado, limite, disponivel: limite == null ? null : limite - usado };
}

/**
 * O que vence de hoje até `dias` − 1 dias à frente: contas fixas de gasto, parcelas fora do cartão e,
 * agrupadas num item só por data, as parcelas do cartão (a fatura).
 */
export function proximosVencimentos(dados, hoje, dias = 7) {
  const ate = somarDias(hoje, dias - 1);
  const movs = movimentos(dados, hoje, ate).filter((m) => m.tipo === 'gasto' && m.origem !== 'lancamento');
  const lista = [];
  const faturas = new Map();
  for (const m of movs) {
    if (ehCartao(m)) {
      const f = faturas.get(m.data) ?? { tipo: 'fatura', data: m.data, valor: 0, itens: [] };
      f.valor += m.valor;
      f.itens.push(m);
      faturas.set(m.data, f);
    } else {
      lista.push({ tipo: m.origem, data: m.data, valor: m.valor, mov: m });
    }
  }
  return [...lista, ...faturas.values()].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
}

/** Gastos do mês por categoria (todas as origens), do maior para o menor. */
export function gastosPorCategoria(dados, mes) {
  const porCategoria = new Map();
  for (const m of movimentos(dados, inicioDoMes(mes), fimDoMes(mes))) {
    if (m.tipo !== 'gasto') continue;
    porCategoria.set(m.categoriaId, (porCategoria.get(m.categoriaId) ?? 0) + m.valor);
  }
  return [...porCategoria].map(([categoriaId, valor]) => ({ categoriaId, valor })).sort((a, b) => b.valor - a.valor);
}

/** Sugestões para lançar de novo: os últimos lançamentos de um tipo, sem repetir categoria + descrição. */
export function recentes(dados, tipo, qtd = 3) {
  const vistos = new Set();
  const lista = [];
  const ordenados = [...dados.lancamentos].reverse().sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
  for (const l of ordenados) {
    if (l.tipo !== tipo) continue;
    const chave = `${l.categoriaId}|${l.descricao.trim().toLocaleLowerCase('pt-BR')}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    lista.push({ categoriaId: l.categoriaId, descricao: l.descricao, valor: l.valor });
    if (lista.length === qtd) break;
  }
  return lista;
}
