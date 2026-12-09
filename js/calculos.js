// Regras de cálculo puras: movimentos, saldo, previsão e limites.
// Não acessa tela nem armazenamento. Valores em centavos; datas 'AAAA-MM-DD'; meses 'AAAA-MM'.

import { mesDe, somarMeses, dataNoMes, inicioDoMes, fimDoMes, ultimoDia } from './datas.js';

const SEM_INICIO = '0000-01-01';

const menor = (a, b) => (a < b ? a : b);
const maior = (a, b) => (a > b ? a : b);

/** Divide o total em n parcelas; a última leva os centavos que sobram. */
export function valorParcelas(total, n) {
  const parcela = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => (i < n - 1 ? parcela : total - parcela * (n - 1)));
}

/**
 * Faturas do cartão que o banco mostrou pagas antes do vencimento, no mesmo mês: mês → data do pagamento.
 * As parcelas dessas faturas saem da conta no dia do pagamento, não no vencimento. Só com um cartão.
 */
function pagasAntes(dados) {
  const mapa = new Map();
  const cartoes = dados.banco?.cartoes ?? [];
  if (cartoes.length !== 1) return mapa;
  for (const f of cartoes[0].faturas ?? []) {
    if (f.pagaEm && f.pagaEm.slice(0, 7) === f.mes && f.pagaEm < dataNoMes(f.mes, dados.cartao.diaVencimento)) {
      mapa.set(f.mes, f.pagaEm);
    }
  }
  return mapa;
}

/** Dia do mês em que as parcelas da compra vencem: o do cartão, ou o da própria compra fora do cartão. */
export function diaDaCompra(dados, compra) {
  return compra.forma === 'outro' ? compra.dia : dados.cartao.diaVencimento;
}

/** Mês do próximo vencimento num dia fixo, contando a partir de hoje (o próprio dia de hoje ainda vale). */
export function proximoVencimento(hoje, dia) {
  const mes = mesDe(hoje);
  return dataNoMes(mes, dia) >= hoje ? mes : somarMeses(mes, 1);
}

/**
 * Quantas parcelas da compra já passaram (data antes de hoje) e quantas faltam.
 * `mes` é o mês da próxima parcela; se não faltar nenhuma, o mês da última.
 */
export function situacaoParcelas(dados, compra, hoje) {
  const dia = diaDaCompra(dados, compra);
  let pagas = 0;
  for (let i = 0; i < compra.parcelas; i++) {
    if (dataNoMes(somarMeses(compra.primeiraParcela, i), dia) < hoje) pagas++;
  }
  const faltam = compra.parcelas - pagas;
  const mes = somarMeses(compra.primeiraParcela, faltam > 0 ? pagas : compra.parcelas - 1);
  return { pagas, faltam, mes };
}

/** Mês da 1ª parcela a partir de "já paguei", "faltam" e o mês de referência (próxima ou última parcela). */
export function primeiraParcelaDe(pagas, faltam, mes) {
  return somarMeses(mes, faltam > 0 ? -pagas : -(pagas - 1));
}

/**
 * Todos os movimentos (lançamentos, ocorrências de contas fixas e parcelas de compras)
 * com data entre `de` e `ate`, inclusive, em ordem crescente de data.
 */
export function movimentos(dados, de = SEM_INICIO, ate) {
  const lista = [];
  const dentro = (data) => data >= de && data <= ate;

  for (const l of dados.lancamentos) {
    if (!dentro(l.data)) continue;
    lista.push({
      data: l.data, tipo: l.tipo, valor: l.valor, categoriaId: l.categoriaId,
      descricao: l.descricao, origem: 'lancamento', refId: l.id, confirmado: l.confirmado === true, importado: l.importado === true,
    });
  }

  const mesFinal = mesDe(ate);
  for (const f of dados.fixas) {
    const ultimoMes = f.fim ? menor(f.fim, mesFinal) : mesFinal;
    for (let m = maior(f.inicio, mesDe(de)); m <= ultimoMes; m = somarMeses(m, 1)) {
      const data = dataNoMes(m, f.dia);
      if (!dentro(data)) continue;
      lista.push({
        data, tipo: f.tipo, valor: f.valor, categoriaId: f.categoriaId,
        descricao: f.descricao, origem: 'fixa', refId: f.id,
      });
    }
  }

  const pagas = pagasAntes(dados);
  for (const c of dados.comprasCartao) {
    const dia = diaDaCompra(dados, c);
    const noCartao = (c.forma ?? 'cartao') === 'cartao';
    // Parcela fora do cartÃ£o jÃ¡ paga (o banco mostrou o Pix): conta na data e no valor do pagamento.
    const pagamentos = new Map((c.pagamentos ?? []).map((p) => [p.mes, p]));
    valorParcelas(c.valorTotal, c.parcelas).forEach((previsto, i) => {
      const mesParcela = somarMeses(c.primeiraParcela, i);
      const pago = noCartao ? null : pagamentos.get(mesParcela);
      const data = pago?.data ?? ((noCartao && pagas.get(mesParcela)) || dataNoMes(mesParcela, dia));
      const valor = pago?.valor ?? previsto;
      if (!dentro(data)) return;
      lista.push({
        data, tipo: 'gasto', valor, categoriaId: c.categoriaId, descricao: c.descricao,
        origem: 'parcela', refId: c.id, parcela: i + 1, totalParcelas: c.parcelas,
        forma: c.forma ?? 'cartao', confirmado: c.confirmado === true || Boolean(pago), importado: c.importado === true,
      });
    });
  }

  return lista.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
}

function totais(movs) {
  let entradas = 0;
  let saidas = 0;
  for (const m of movs) {
    if (m.tipo === 'entrada') entradas += m.valor;
    else saidas += m.valor;
  }
  return { entradas, saidas };
}

/** Saldo ao fim do dia `data`: saldo inicial (no início do dia dele) + entradas − gastos. */
export function saldoEm(dados, data) {
  const de = dados.saldoInicial?.data ?? SEM_INICIO;
  const valorInicial = dados.saldoInicial?.valor ?? 0;
  if (data < de) return valorInicial;
  const { entradas, saidas } = totais(movimentos(dados, de, data));
  return valorInicial + entradas - saidas;
}

/** Entradas, saídas e movimentos do mês inteiro (sem o corte do saldo inicial). */
export function resumoMes(dados, mes) {
  const movs = movimentos(dados, inicioDoMes(mes), fimDoMes(mes));
  return { ...totais(movs), movimentos: movs };
}

/** Previsão mês a mês, a partir de `mesInicial`. Movimentos antes do saldo inicial não entram. */
export function previsao(dados, mesInicial, qtd = 12) {
  const corte = dados.saldoInicial?.data ?? SEM_INICIO;
  return Array.from({ length: qtd }, (_, i) => {
    const mes = somarMeses(mesInicial, i);
    const fim = fimDoMes(mes);
    const de = maior(inicioDoMes(mes), corte);
    const movs = de <= fim ? movimentos(dados, de, fim) : [];
    return { mes, ...totais(movs), saldoFim: saldoEm(dados, fim), movimentos: movs };
  });
}

/**
 * Saldo no fim de cada dia do mês, com as entradas e saídas do dia.
 * Dias antes da data do saldo inicial ficam com saldo null (não há como calcular).
 */
export function saldoDiario(dados, mes) {
  const corte = dados.saldoInicial?.data ?? SEM_INICIO;
  const porDia = new Map();
  for (const m of movimentos(dados, inicioDoMes(mes), fimDoMes(mes))) {
    const dia = porDia.get(m.data) ?? { entradas: 0, saidas: 0 };
    if (m.tipo === 'entrada') dia.entradas += m.valor;
    else dia.saidas += m.valor;
    porDia.set(m.data, dia);
  }

  const dias = [];
  let saldo = null;
  for (let d = 1; d <= ultimoDia(mes); d++) {
    const data = dataNoMes(mes, d);
    const { entradas, saidas } = porDia.get(data) ?? { entradas: 0, saidas: 0 };
    if (data < corte) {
      dias.push({ data, saldo: null, entradas, saidas });
      continue;
    }
    saldo = saldo === null ? saldoEm(dados, data) : saldo + entradas - saidas;
    dias.push({ data, saldo, entradas, saidas });
  }
  return dias;
}

/** O primeiro dia com o menor saldo (ignora dias sem saldo), ou null. */
export function menorDia(dias) {
  let menor = null;
  for (const dia of dias) {
    if (dia.saldo !== null && (menor === null || dia.saldo < menor.saldo)) menor = dia;
  }
  return menor;
}

/** 'ok' abaixo de 80%, 'alerta' de 80% a 100%, 'estourado' acima de 100%. */
export function situacaoLimite(uso, limite) {
  if (uso * 100 < limite * 80) return 'ok';
  if (uso <= limite) return 'alerta';
  return 'estourado';
}

/** Uso do mês em cada categoria de gasto que tem limite. */
export function usoLimites(dados, mes) {
  const movs = resumoMes(dados, mes).movimentos;
  return dados.categorias
    .filter((c) => c.tipo === 'gasto' && c.limite != null)
    .map((c) => {
      const uso = movs
        .filter((m) => m.tipo === 'gasto' && m.categoriaId === c.id)
        .reduce((soma, m) => soma + m.valor, 0);
      return { categoriaId: c.id, nome: c.nome, uso, limite: c.limite, situacao: situacaoLimite(uso, c.limite) };
    });
}
