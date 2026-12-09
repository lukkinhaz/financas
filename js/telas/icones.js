// Ícones e cores das categorias (SVG desenhado aqui, sem arquivos externos, para funcionar offline).

import { h, s } from '../ui.js';

// Traços em viewBox 24×24.
const DESENHOS = {
  carrinho: ['M3 4h2.2l2.3 10.5h10.3L20 7.5H6.3', 'M9.5 19.5h.01', 'M17 19.5h.01'],
  casa: ['M3.5 10.5 12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z'],
  raio: ['M13 2.5 4.5 13.5H11l-1 8 8.5-11H12z'],
  carro: ['M4 16.5v-4.2L6.3 7h11.4l2.3 5.3v4.2z', 'M4 16.5V19h3v-2.5', 'M17 16.5V19h3v-2.5', 'M7.5 13h.01', 'M16.5 13h.01'],
  talheres: ['M6.5 3v7a2 2 0 0 0 4 0V3', 'M8.5 12v9', 'M17.5 21V3c-2.2 1.2-3.5 4-3.5 7.5h3.5'],
  coracao: ['M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z'],
  ingresso: ['M3 7.5h18V10a2 2 0 0 0 0 4v2.5H3V14a2 2 0 0 0 0-4z', 'M14.5 7.5v9'],
  sacola: ['M5 8h14l-1.2 12.5H6.2z', 'M9 10V6.5a3 3 0 0 1 6 0V10'],
  pontos: ['M6 12h.01', 'M12 12h.01', 'M18 12h.01'],
  carteira: ['M3.5 7.5h15a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z', 'M3.5 7.5 15 4.5v3', 'M16.5 14h.01'],
  estrela: ['M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z'],
  seta: ['M12 4.5v14', 'M6.5 13 12 18.5 17.5 13'],
  cartao: ['M3 6.5h18v11H3z', 'M3 10.5h18', 'M7 14.5h3'],
};

const PADRAO = {
  mercado: ['carrinho', '#10B981'],
  moradia: ['casa', '#4F46E5'],
  'contas-casa': ['raio', '#F59E0B'],
  transporte: ['carro', '#0EA5E9'],
  'alimentacao-fora': ['talheres', '#EF4444'],
  saude: ['coracao', '#EC4899'],
  lazer: ['ingresso', '#8B5CF6'],
  compras: ['sacola', '#F97316'],
  'outros-gasto': ['pontos', '#94A3B8'],
  salario: ['carteira', '#0E9F6E'],
  extra: ['estrela', '#EAB308'],
  'outros-entrada': ['seta', '#64748B'],
};

// Cores para as categorias criadas pelo usuário (escolhida pelo id, sempre a mesma).
const CORES_EXTRAS = ['#14B8A6', '#6366F1', '#D946EF', '#84CC16', '#F43F5E', '#06B6D4', '#A855F7', '#FB923C'];

function hash(texto) {
  let n = 0;
  for (const c of texto) n = (n * 31 + c.codePointAt(0)) >>> 0;
  return n;
}

export function corCategoria(id) {
  return PADRAO[id]?.[1] ?? CORES_EXTRAS[hash(id) % CORES_EXTRAS.length];
}

export function desenho(nome) {
  return s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: 'svg-ic' },
    (DESENHOS[nome] ?? []).map((d) => s('path', { d })));
}

/** Quadradinho colorido com o ícone da categoria (ou a inicial do nome, nas categorias criadas). */
export function iconeCategoria(categoria, extra = '') {
  const id = categoria?.id ?? '';
  const cor = corCategoria(id);
  const nome = PADRAO[id]?.[0];
  return h('span', { class: `ic ${extra}`, style: `--c:${cor}`, 'aria-hidden': 'true' },
    nome ? desenho(nome) : h('b', {}, (categoria?.nome ?? '?').trim().charAt(0).toUpperCase() || '?'));
}

/** Ícone avulso (ex.: 'cartao') com uma cor. */
export function iconeLivre(nome, cor) {
  return h('span', { class: 'ic', style: `--c:${cor}`, 'aria-hidden': 'true' }, desenho(nome));
}
