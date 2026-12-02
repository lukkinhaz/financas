// Pequenos helpers usados por várias telas.

import { h } from '../ui.js';
import { formatarMoeda } from '../formato.js';

export const capitalizar = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

export function nomeCategoria(dados, id) {
  return dados.categorias.find((c) => c.id === id)?.nome ?? 'Sem categoria';
}

export function valorComSinal(tipo, valor) {
  return `${tipo === 'gasto' ? '−' : '+'} ${formatarMoeda(valor)}`;
}

/** Faixa de aviso. tipo: 'info' | 'alerta' | 'erro'. */
export function faixa(tipo, texto, ...acoes) {
  return h('div', { class: `faixa ${tipo}`, role: tipo === 'erro' ? 'alert' : 'status' },
    h('p', {}, texto),
    acoes.length ? h('div', { class: 'faixa-acoes' }, acoes) : null);
}

export function botaoLink(texto, onclick) {
  return h('button', { type: 'button', class: 'botao-link', onclick }, texto);
}

/** Linha "rótulo .......... valor" usada em resumos. */
export function linhaResumo(rotulo, valor, classe = '') {
  return h('div', { class: 'linha-resumo' }, h('span', {}, rotulo), h('strong', { class: classe }, valor));
}
