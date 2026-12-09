// Conversão dos dados da Pluggy para o formato do app. Funções puras (sem rede), testadas em
// tests/servidor.test.js. Valores em centavos; datas 'AAAA-MM-DD'; meses 'AAAA-MM'.

const pad = (n) => String(n).padStart(2, '0');
const FUSO_BRASIL_MS = 3 * 60 * 60 * 1000;

function somarMeses(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${pad((total % 12) + 1)}`;
}

function ultimoDia(mes) {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

/** Data no horário de Brasília. A Pluggy manda ISO em UTC; meia-noite exata é "só a data". */
export function dataLocal(iso) {
  if (typeof iso !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  if (/T00:00:00(\.0+)?(Z|\+00:00)$/.test(iso)) return iso.slice(0, 10);
  return new Date(ms - FUSO_BRASIL_MS).toISOString().slice(0, 10);
}

/** Reais (número da API) → centavos positivos. */
export function centavos(n) {
  return Math.round(Math.abs(n) * 100);
}

export function normalizarDescricao(t) {
  return (t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\bparc(ela)?\b\.?/g, ' ')
    .replace(/\b\d{1,2}\s*(\/|de)\s*\d{1,2}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function resumo(texto) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
  return [...bytes.slice(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Regra de fatura do cartão a partir dos dados da conta (creditData): dia de fechamento e quantos
 * meses depois do fechamento a fatura vence. Null se a conta não informar.
 */
export function regraFatura(conta) {
  const fechamento = dataLocal(conta?.creditData?.balanceCloseDate);
  const vencimento = dataLocal(conta?.creditData?.balanceDueDate);
  if (!fechamento || !vencimento || vencimento < fechamento) return null;
  const [af, mf] = fechamento.split('-').map(Number);
  const [av, mv] = vencimento.split('-').map(Number);
  const deslocamento = (av * 12 + mv) - (af * 12 + mf);
  if (deslocamento < 0 || deslocamento > 1) return null;
  return { diaFechamento: Number(fechamento.slice(8, 10)), deslocamento };
}

/** Mês da fatura em que cai uma transação de cartão feita em `data` (compras no dia do fechamento vão para a seguinte). */
export function mesPelaRegra(data, regra) {
  if (!regra) return null;
  const mes = data.slice(0, 7);
  const fechamento = Math.min(regra.diaFechamento, ultimoDia(mes));
  const mesFechamento = Number(data.slice(8, 10)) < fechamento ? mes : somarMeses(mes, 1);
  return somarMeses(mesFechamento, regra.deslocamento);
}

/**
 * Quando o banco não informa o fechamento, descobre a regra pelas transações que já têm fatura (via billId):
 * o dia de fechamento e o deslocamento que acertam mais, preferindo fechar ~7 dias antes do vencimento.
 * Sem transações suficientes, usa só essa preferência (se souber o dia do vencimento). Null se não der.
 */
export function inferirRegra(transacoes, vencimento) {
  const diaVenc = vencimento ? Number(vencimento.slice(8, 10)) : null;
  const comMes = (transacoes ?? []).filter((t) => t?.cartao?.mesFatura && !t.pendente);
  const distancia = (r) => (diaVenc == null ? 0
    : Math.abs((r.deslocamento === 0 ? diaVenc - r.diaFechamento : diaVenc + 30 - r.diaFechamento) - 7));
  let melhor = null;
  for (let deslocamento = 0; deslocamento <= 1; deslocamento++) {
    for (let diaFechamento = 1; diaFechamento <= 28; diaFechamento++) {
      const r = { diaFechamento, deslocamento };
      const erros = comMes.filter((t) => mesPelaRegra(t.data, r) !== t.cartao.mesFatura).length;
      const d = distancia(r);
      if (!melhor || erros < melhor.erros || (erros === melhor.erros && d < melhor.d)) melhor = { r, erros, d };
    }
  }
  if (comMes.length < 3) return diaVenc == null ? null : melhor.r;
  return melhor.erros <= Math.floor(comMes.length * 0.1) ? melhor.r : null;
}

/**
 * Completa o mês da fatura das transações de cartão que vieram sem ele. Compra pendente nunca cai numa
 * fatura já fechada: vai no mínimo para a fatura aberta hoje.
 */
export function completarFaturas(transacoes, regra, hoje) {
  if (!regra) return;
  const aberta = mesPelaRegra(hoje, regra);
  for (const t of transacoes) {
    if (!t?.cartao) continue;
    if (!t.cartao.mesFatura) t.cartao.mesFatura = mesPelaRegra(t.data, regra);
    if (t.pendente && t.cartao.mesFatura < aberta) t.cartao.mesFatura = aberta;
  }
}

/** Total de cada fatura fechada (mês do vencimento → centavos), das mais recentes, até 6. */
export function totaisDasFaturas(faturas) {
  const lista = [];
  for (const f of faturas ?? []) {
    const venc = dataLocal(f?.dueDate);
    if (!venc || typeof f.totalAmount !== 'number' || !Number.isFinite(f.totalAmount)) continue;
    lista.push({ mes: venc.slice(0, 7), total: Math.round(f.totalAmount * 100), vencimento: venc });
  }
  return lista.sort((a, b) => (a.mes < b.mes ? 1 : -1)).slice(0, 6);
}

function menosDias(data, n) {
  const [a, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d - n)).toISOString().slice(0, 10);
}

/**
 * Marca a data em que cada fatura fechada foi paga (`pagaEm`), se aparece no cartão um pagamento do mesmo
 * valor (até 1% ou R$ 1) nos 20 dias antes do vencimento. Pagar antes do vencimento tira o dinheiro da conta antes.
 */
export function marcarPagas(faturas, transacoes) {
  for (const f of faturas ?? []) {
    const pagamento = (transacoes ?? [])
      .filter((t) => t?.conta === 'cartao' && t.tipo === 'entrada'
        && Math.abs(t.valor - f.total) <= Math.max(100, Math.round(f.total * 0.01))
        && t.data <= f.vencimento && t.data >= menosDias(f.vencimento, 20))
      .sort((a, b) => (a.data < b.data ? -1 : 1))[0];
    if (pagamento) f.pagaEm = pagamento.data;
  }
}

/** Mapa id da fatura → mês do vencimento, a partir de GET /bills. */
export function mesesDasFaturas(faturas) {
  const mapa = new Map();
  for (const f of faturas ?? []) {
    const venc = dataLocal(f?.dueDate);
    if (typeof f?.id === 'string' && venc) mapa.set(f.id, venc.slice(0, 7));
  }
  return mapa;
}

const inteiroEntre = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;

/**
 * Converte uma transação da Pluggy. `conta` é a conta da Pluggy (type BANK ou CREDIT);
 * `fatura` = { porId: Map, regra } só para cartão. Devolve null se não der para usar.
 */
export async function converterTransacao(tx, conta, fatura = { porId: new Map(), regra: null }) {
  const ehCartao = conta.type === 'CREDIT';
  if (!ehCartao && conta.type !== 'BANK') return null;
  if (typeof tx?.id !== 'string' || typeof tx.amount !== 'number' || !Number.isFinite(tx.amount)) return null;
  const data = dataLocal(tx.date);
  if (!data) return null;
  const naMoedaDaConta = typeof tx.amountInAccountCurrency === 'number' && Number.isFinite(tx.amountInAccountCurrency)
    ? tx.amountInAccountCurrency : tx.amount;
  const valor = centavos(naMoedaDaConta);
  if (valor <= 0) return null;

  // Cartão: valor positivo é compra, negativo é pagamento/estorno (regra documentada da Pluggy).
  // Conta: DEBIT é saída, CREDIT é entrada; sem `type`, vale o sinal (negativo = saída).
  let tipo;
  if (ehCartao) tipo = tx.amount > 0 ? 'gasto' : 'entrada';
  else if (tx.type === 'DEBIT' || tx.type === 'CREDIT') tipo = tx.type === 'DEBIT' ? 'gasto' : 'entrada';
  else tipo = tx.amount < 0 ? 'gasto' : 'entrada';

  const descricao = String(tx.description ?? tx.descriptionRaw ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const t = {
    id: tx.id,
    conta: ehCartao ? 'cartao' : 'conta',
    contaNome: String(conta.marketingName || conta.name || (ehCartao ? 'Cartão' : 'Conta')).slice(0, 60),
    data,
    descricao,
    valor,
    tipo,
    categoriaBanco: typeof tx.category === 'string' ? tx.category.slice(0, 60) : null,
    pendente: tx.status === 'PENDING',
  };

  if (ehCartao) {
    const meta = tx.creditCardMetadata ?? {};
    const totalParcelas = inteiroEntre(meta.totalInstallments, 1, 60) ? meta.totalInstallments : 1;
    const parcela = inteiroEntre(meta.installmentNumber, 1, totalParcelas) ? meta.installmentNumber : 1;
    const dataCompra = dataLocal(meta.purchaseDate);
    const valorTotal = typeof meta.totalAmount === 'number' && Number.isFinite(meta.totalAmount) && meta.totalAmount !== 0
      ? centavos(meta.totalAmount) : null;
    const mesFatura = (typeof meta.billId === 'string' && fatura.porId.get(meta.billId))
      || mesPelaRegra(data, fatura.regra) || null;
    const idCompra = totalParcelas > 1
      ? `c${await resumo(`${conta.id}|${dataCompra ?? `v${valor}`}|${totalParcelas}|${normalizarDescricao(descricao)}`)}`
      : null;
    t.cartao = { mesFatura, parcela, totalParcelas, valorTotal, dataCompra, idCompra };
  }
  return t;
}

const centavosOuNull = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 100) : null);

/**
 * Limite do cartão como o banco informa: { nome, limite, disponivel, fatura, vencimento } (centavos; fatura =
 * saldo da fatura atual; vencimento 'AAAA-MM-DD'). Null se a conta não é cartão ou não informa o limite.
 */
export function resumoDoCartao(conta) {
  if (conta?.type !== 'CREDIT') return null;
  const cd = conta.creditData ?? {};
  const limite = centavosOuNull(cd.creditLimit);
  const disponivel = centavosOuNull(cd.availableCreditLimit);
  if (limite == null && disponivel == null) return null;
  const fatura = centavosOuNull(conta.balance);
  return {
    nome: String(conta.marketingName || conta.name || 'Cartão').slice(0, 60),
    limite: limite != null && limite >= 0 ? limite : null,
    disponivel,
    fatura: fatura != null ? Math.abs(fatura) : null,
    vencimento: dataLocal(cd.balanceDueDate),
  };
}

/** Saldo da conta corrente como o banco informa: { nome, saldo } (centavos). Null se não é conta ou não tem saldo. */
export function resumoDaConta(conta) {
  if (conta?.type !== 'BANK') return null;
  const saldo = centavosOuNull(conta.balance);
  if (saldo == null) return null;
  return { nome: String(conta.marketingName || conta.name || 'Conta').slice(0, 60), saldo };
}

/** Aviso sobre a conexão (item) da Pluggy, ou null se está tudo bem. */
export function avisoDoItem(item, hoje) {
  const nome = item?.connector?.name ? `"${item.connector.name}"` : 'do banco';
  const erro = item?.executionStatus === 'USER_AUTHORIZATION_EXPIRED' || item?.error?.code === 'USER_AUTHORIZATION_EXPIRED';
  if (erro || item?.status === 'LOGIN_ERROR') {
    return { grave: true, texto: `A autorização ${nome} venceu ou deu erro. Conecte de novo pelo Meu Pluggy.` };
  }
  if (item?.status === 'OUTDATED') {
    return { grave: false, texto: `A conexão ${nome} não atualizou na última tentativa. Os dados podem estar atrasados.` };
  }
  const expira = dataLocal(item?.consentExpiresAt);
  if (expira && hoje) {
    const dias = (Date.parse(`${expira}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / 86400000;
    if (dias <= 30) return { grave: false, texto: `A autorização ${nome} vence em ${expira.split('-').reverse().join('/')}. Renove no Meu Pluggy.` };
  }
  return null;
}
