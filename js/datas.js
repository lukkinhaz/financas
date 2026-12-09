// Aritmética de datas ('AAAA-MM-DD') e meses ('AAAA-MM'), sem fuso horário.

const pad = (n, tamanho = 2) => String(n).padStart(tamanho, '0');

const DIAS_NO_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function bissexto(ano) {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

function partesMes(mes) {
  const [ano, m] = mes.split('-').map(Number);
  return [ano, m];
}

export function hojeLocal(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function mesDe(data) {
  return data.slice(0, 7);
}

export function somarMeses(mes, n) {
  const [ano, m] = partesMes(mes);
  const total = ano * 12 + (m - 1) + n;
  return `${pad(Math.floor(total / 12), 4)}-${pad((total % 12) + 1)}`;
}

export function ultimoDia(mes) {
  const [ano, m] = partesMes(mes);
  if (m === 2 && bissexto(ano)) return 29;
  return DIAS_NO_MES[m - 1];
}

export function dataNoMes(mes, dia) {
  return `${mes}-${pad(Math.min(dia, ultimoDia(mes)))}`;
}

/** Soma (ou subtrai) dias a uma data 'AAAA-MM-DD'. */
export function somarDias(data, n) {
  const [a, m, d] = data.split('-').map(Number);
  const r = new Date(Date.UTC(a, m - 1, d + n));
  return `${pad(r.getUTCFullYear(), 4)}-${pad(r.getUTCMonth() + 1)}-${pad(r.getUTCDate())}`;
}

export function inicioDoMes(mes) {
  return `${mes}-01`;
}

export function fimDoMes(mes) {
  return dataNoMes(mes, 31);
}

export function mesValido(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}$/.test(s)) return false;
  const m = Number(s.slice(5, 7));
  return m >= 1 && m <= 12;
}

export function dataValida(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const mes = s.slice(0, 7);
  if (!mesValido(mes)) return false;
  const dia = Number(s.slice(8, 10));
  return dia >= 1 && dia <= ultimoDia(mes);
}
