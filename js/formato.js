// Formatação e leitura de valores (centavos) e datas, em português do Brasil.

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const MESES_LONGOS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/**
 * Lê um valor digitado ("1.234,56", "12,5", "12.5", "R$ 10") e devolve centavos.
 * Devolve null se o texto for inválido, ou se for zero/negativo sem aceitarZeroENegativo.
 */
export function lerValor(texto, { aceitarZeroENegativo = false } = {}) {
  if (typeof texto !== 'string') return null;
  let s = texto.replace(/R\$/gi, '').replace(/\s/g, '');
  let negativo = false;
  if (s.startsWith('-')) {
    negativo = true;
    s = s.slice(1);
  }
  if (!s) return null;

  let inteiro;
  let decimal = '';
  if (s.includes(',')) {
    const m = s.match(/^(\d{1,3}(?:\.\d{3})+|\d+),(\d{0,2})$/);
    if (!m) return null;
    inteiro = m[1].replace(/\./g, '');
    decimal = m[2];
  } else if (/^\d+\.\d{1,2}$/.test(s)) {
    [inteiro, decimal] = s.split('.');
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(s) || /^\d+$/.test(s)) {
    inteiro = s.replace(/\./g, '');
  } else {
    return null;
  }

  const centavos = Number(inteiro) * 100 + Number((decimal + '00').slice(0, 2));
  if (!Number.isSafeInteger(centavos)) return null;
  const valor = negativo && centavos !== 0 ? -centavos : centavos;
  if (!aceitarZeroENegativo && valor <= 0) return null;
  return valor;
}

export function formatarMoeda(centavos) {
  return MOEDA.format(centavos / 100);
}

/** Valor para preencher um campo de edição: 123456 → "1234,56". */
export function valorParaCampo(centavos) {
  const sinal = centavos < 0 ? '-' : '';
  const abs = Math.abs(centavos);
  return `${sinal}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

export function formatarData(data) {
  const [a, m, d] = data.split('-');
  return `${d}/${m}/${a}`;
}

export function formatarMes(mes) {
  const [a, m] = mes.split('-');
  return `${MESES_CURTOS[Number(m) - 1]}/${a}`;
}

export function formatarMesLongo(mes) {
  const [a, m] = mes.split('-');
  return `${MESES_LONGOS[Number(m) - 1]} de ${a}`;
}

export function formatarDiaLista(data) {
  const [a, m, d] = data.split('-').map(Number);
  const semana = DIAS_SEMANA[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
  return `${semana}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}
