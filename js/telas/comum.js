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

/** Valor em destaque com os centavos menores: "R$ 3.482,50". */
export function valorGrande(centavos) {
  const texto = formatarMoeda(centavos);
  const i = texto.lastIndexOf(',');
  return h('p', { class: 'valor-grande' }, texto.slice(0, i), h('small', {}, texto.slice(i)));
}

/** Título de uma seção da tela, com uma ação opcional à direita. */
export function tituloSecao(texto, acao = null) {
  return h('div', { class: 'titulo-secao' }, h('h2', {}, texto), acao);
}

/** Linha "rótulo .......... valor" usada em resumos. */
export function linhaResumo(rotulo, valor, classe = '') {
  return h('div', { class: 'linha-resumo' }, h('span', {}, rotulo), h('strong', { class: classe }, valor));
}
