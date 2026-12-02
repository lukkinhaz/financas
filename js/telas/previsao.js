// Tela Previsão: saldo no fim de cada um dos próximos 12 meses.

import { h, s, abrirFolha } from '../ui.js';
import { previsao } from '../calculos.js';
import { mesDe, somarMeses } from '../datas.js';
import { formatarMoeda, formatarMes, formatarMesLongo, MESES_CURTOS } from '../formato.js';
import { capitalizar, linhaResumo } from './comum.js';
import { itemMovimento } from './lancamentos.js';
import { blocoDiario } from './diario.js';

function cartaoDiario(ctx) {
  const mes = ctx.ui.mesDiario ?? mesDe(ctx.hoje);
  const trocar = (n) => {
    ctx.ui.mesDiario = somarMeses(mes, n);
    ctx.redesenhar();
  };
  return h('section', { class: 'cartao' },
    h('div', { class: 'nav-mes' },
      h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Mês anterior', onclick: () => trocar(-1) }, '‹'),
      h('h2', {}, `Dia a dia · ${capitalizar(formatarMes(mes))}`),
      h('button', { type: 'button', class: 'botao-icone', 'aria-label': 'Próximo mês', onclick: () => trocar(1) }, '›')),
    blocoDiario(ctx, mes));
}

function grafico(meses, aoTocar) {
  const largura = 340;
  const topo = 8;
  const base = 150;
  const valores = meses.map((m) => m.saldoFim);
  const maximo = Math.max(0, ...valores);
  const minimo = Math.min(0, ...valores);
  const faixa = maximo - minimo || 1;
  const y = (v) => topo + ((maximo - v) / faixa) * (base - topo);
  const y0 = y(0);
  const passo = largura / meses.length;
  const larguraBarra = passo * 0.62;

  return s('svg', {
    viewBox: `0 0 ${largura} 172`, class: 'grafico', role: 'img',
    'aria-label': 'Gráfico do saldo previsto no fim de cada mês',
  },
  meses.map((m, i) => {
    const x = i * passo + (passo - larguraBarra) / 2;
    const yValor = y(m.saldoFim);
    const altura = Math.max(Math.abs(yValor - y0), 1.5);
    const mesNumero = Number(m.mes.slice(5, 7));
    return s('g', { class: 'barra-grupo', onclick: () => aoTocar(m) },
      s('title', {}, `${formatarMes(m.mes)}: ${formatarMoeda(m.saldoFim)}`),
      s('rect', { x: i * passo, y: 0, width: passo, height: 172, class: 'alvo' }),
      s('rect', {
        x, y: Math.min(yValor, y0), width: larguraBarra, height: altura, rx: 3,
        class: m.saldoFim < 0 ? 'barra-neg' : 'barra-pos',
      }),
      s('text', { x: x + larguraBarra / 2, y: 166, 'text-anchor': 'middle', class: 'rotulo-grafico' },
        mesNumero === 1 ? `${MESES_CURTOS[0]}/${m.mes.slice(2, 4)}` : MESES_CURTOS[mesNumero - 1]));
  }),
  s('line', { x1: 0, x2: largura, y1: y0, y2: y0, class: 'linha-zero' }));
}

function abrirDetalhe(ctx, m) {
  const grupos = [
    ['Contas fixas', m.movimentos.filter((x) => x.origem === 'fixa')],
    ['Parcelas do cartão', m.movimentos.filter((x) => x.origem === 'parcela')],
    ['Lançamentos', m.movimentos.filter((x) => x.origem === 'lancamento')],
  ].filter(([, lista]) => lista.length > 0);

  const subtotal = (lista) => lista.reduce((t, x) => t + (x.tipo === 'entrada' ? x.valor : -x.valor), 0);

  abrirFolha(capitalizar(formatarMesLongo(m.mes)), h('div', { class: 'detalhe' },
    h('div', { class: 'cartao' },
      linhaResumo('Entradas', `+ ${formatarMoeda(m.entradas)}`, 'entrada'),
      linhaResumo('Saídas', `− ${formatarMoeda(m.saidas)}`, 'gasto'),
      linhaResumo('Saldo no fim do mês', formatarMoeda(m.saldoFim), m.saldoFim < 0 ? 'negativo' : '')),
    h('div', { class: 'cartao' }, h('h2', {}, 'Dia a dia'), blocoDiario(ctx, m.mes)),
    grupos.length === 0
      ? h('p', { class: 'vazio' }, 'Nada lançado para este mês.')
      : grupos.map(([titulo, lista]) => h('section', { class: 'grupo-dia' },
        h('h3', {}, `${titulo} · ${formatarMoeda(subtotal(lista))}`),
        h('ul', { class: 'lista cartao' }, lista.map((x) => itemMovimento(ctx, x, { comData: true })))))));
}

export function telaPrevisao(ctx) {
  const meses = previsao(ctx.dados, mesDe(ctx.hoje));
  const menor = meses.reduce((a, b) => (b.saldoFim < a.saldoFim ? b : a));
  const ultimo = meses[meses.length - 1];
  const detalhe = (m) => abrirDetalhe(ctx, m);

  return h('div', { class: 'tela' },
    cartaoDiario(ctx),
    h('section', { class: 'cartao' },
      h('h2', {}, 'Próximos 12 meses'),
      linhaResumo(`Saldo previsto em ${formatarMes(ultimo.mes)}`, formatarMoeda(ultimo.saldoFim),
        ultimo.saldoFim < 0 ? 'negativo' : ''),
      linhaResumo(`Menor saldo (${formatarMes(menor.mes)})`, formatarMoeda(menor.saldoFim),
        menor.saldoFim < 0 ? 'negativo' : ''),
      grafico(meses, detalhe),
      h('p', { class: 'dica' }, 'Toque num mês para ver o que entra nele.')),
    h('ul', { class: 'lista cartao lista-meses' }, meses.map((m) => h('li', {},
      h('button', { type: 'button', class: 'item', onclick: () => detalhe(m) },
        h('span', { class: 'item-texto' },
          h('span', { class: 'item-titulo' }, capitalizar(formatarMes(m.mes))),
          h('span', { class: 'item-sub' },
            h('span', { class: 'entrada' }, `+ ${formatarMoeda(m.entradas)}`), '  ',
            h('span', { class: 'gasto' }, `− ${formatarMoeda(m.saidas)}`))),
        h('span', { class: `valor ${m.saldoFim < 0 ? 'negativo' : ''}` }, formatarMoeda(m.saldoFim)))))),
    h('p', { class: 'dica' },
      'A previsão considera só o que está lançado: contas fixas, salário, parcelas do cartão e '
      + 'lançamentos com data futura. Gastos do dia a dia ainda não lançados não entram.'));
}
