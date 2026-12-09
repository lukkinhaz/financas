// Tela Lançamentos: movimentos do mês, agrupados por dia.

import { h } from '../ui.js';
import { resumoMes } from '../calculos.js';
import { mesDe, somarMeses } from '../datas.js';
import { formatarMoeda, formatarMesLongo, formatarDiaLista } from '../formato.js';
import { abrirFormLancamento, abrirFormFixa } from './formularios.js';
import { capitalizar, nomeCategoria, valorComSinal, botaoLink } from './comum.js';
import { iconeCategoria } from './icones.js';
import { lerConexao } from '../conexao.js';
import { buscarDoBanco } from './banco.js';

function marcador(m) {
  // "banco" = veio do banco; ✓ = lançado por você e confirmado pelo banco.
  const confirmado = m.importado
    ? h('span', { class: 'marcador banco', title: 'Veio do banco' }, 'banco')
    : m.confirmado
      ? h('span', { class: 'marcador confirmado', title: 'Confirmado pelo banco', 'aria-label': 'confirmado pelo banco' }, '✓')
      : null;
  if (m.origem === 'fixa') return h('span', { class: 'marcador' }, 'fixa');
  if (m.origem === 'parcela' && m.totalParcelas === 1) return [h('span', { class: 'marcador' }, 'cartão'), ' ', confirmado];
  if (m.origem === 'parcela') return [h('span', { class: 'marcador parcela' }, `${m.parcela}/${m.totalParcelas}`), ' ', confirmado];
  return confirmado;
}

function abrir(ctx, m) {
  if (m.origem === 'fixa') abrirFormFixa(ctx, m.refId);
  else abrirFormLancamento(ctx, { origem: m.origem, refId: m.refId });
}

export function itemMovimento(ctx, m, { comData = false } = {}) {
  const categoria = nomeCategoria(ctx.dados, m.categoriaId);
  return h('li', {},
    h('button', { type: 'button', class: 'item', onclick: () => abrir(ctx, m) },
      iconeCategoria(ctx.dados.categorias.find((c) => c.id === m.categoriaId)),
      h('span', { class: 'item-texto' },
        h('span', { class: 'item-titulo' }, m.descricao || categoria, ' ', marcador(m)),
        h('span', { class: 'item-sub' },
          comData ? `${m.data.slice(8, 10)}/${m.data.slice(5, 7)} · ` : '',
          m.descricao ? categoria : (m.origem === 'lancamento' ? 'lançamento' : m.origem === 'fixa' ? 'conta fixa' : 'parcela'))),
      h('span', { class: `valor ${m.tipo}` }, valorComSinal(m.tipo, m.valor))));
}

export function telaLancamentos(ctx) {
  const mesAtual = mesDe(ctx.hoje);
  const mes = ctx.ui.mesLancamentos ?? mesAtual;
  const resumo = resumoMes(ctx.dados, mes);
  const trocar = (n) => {
    ctx.ui.mesLancamentos = somarMeses(mes, n);
    ctx.redesenhar();
  };

  const porDia = new Map();
  for (const m of [...resumo.movimentos].reverse()) {
    if (!porDia.has(m.data)) porDia.set(m.data, []);
    porDia.get(m.data).push(m);
  }

  return h('div', { class: 'tela' },
    h('div', { class: 'nav-mes' },
      h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Mês anterior', onclick: () => trocar(-1) }, '‹'),
      h('h2', {}, capitalizar(formatarMesLongo(mes))),
      h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Próximo mês', onclick: () => trocar(1) }, '›')),
    mes !== mesAtual
      ? h('p', { class: 'centro' }, botaoLink('Voltar para o mês atual', () => {
        ctx.ui.mesLancamentos = null;
        ctx.redesenhar();
      }))
      : null,
    lerConexao()
      ? h('button', { type: 'button', class: 'botao-banco', onclick: () => buscarDoBanco(ctx) }, '⟳ Buscar do banco')
      : null,
    h('div', { class: 'totais' },
      h('div', { class: 'total' }, h('span', {}, 'Entradas'), h('strong', { class: 'entrada' }, formatarMoeda(resumo.entradas))),
      h('div', { class: 'total' }, h('span', {}, 'Gastos'), h('strong', { class: 'gasto' }, formatarMoeda(resumo.saidas)))),
    porDia.size === 0
      ? h('p', { class: 'vazio' }, 'Nenhum lançamento neste mês.')
      : [...porDia].map(([dia, movs]) => h('section', { class: 'grupo-dia' },
        h('h3', {}, formatarDiaLista(dia)),
        h('ul', { class: 'lista cartao' }, movs.map((m) => itemMovimento(ctx, m))))));
}
