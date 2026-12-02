// Gráfico "Dia a dia": saldo previsto no fim de cada dia do mês.

import { h, s } from '../ui.js';
import { saldoDiario, menorDia } from '../calculos.js';
import { formatarMoeda } from '../formato.js';
import { linhaResumo } from './comum.js';

const LARGURA = 340;
const ALTURA = 160;
const MARGEM = 6;
const TOPO = 18;
const BASE = 136;

const numeroDoDia = (data) => Number(data.slice(8, 10));
const dataCurta = (data) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;

function ancora(i, total) {
  if (i < 2) return 'start';
  if (i > total - 3) return 'end';
  return 'middle';
}

/** Resumo + gráfico do saldo dia a dia + leitura ao tocar. */
export function blocoDiario(ctx, mes) {
  const dias = saldoDiario(ctx.dados, mes);
  const validos = dias.filter((d) => d.saldo !== null);
  if (validos.length === 0) {
    return h('p', { class: 'dica' }, 'Este mês é anterior ao saldo inicial; não há como calcular o saldo dia a dia.');
  }

  const menor = menorDia(dias);
  const ultimo = dias[dias.length - 1];
  const hoje = dias.find((d) => d.data === ctx.hoje && d.saldo !== null);

  const valores = validos.map((d) => d.saldo);
  let maximo = Math.max(...valores);
  let minimo = Math.min(...valores);
  if (maximo === minimo) {
    maximo += 10000;
    minimo -= 10000;
  }
  const folga = (maximo - minimo) * 0.08;
  maximo += folga;
  minimo -= folga;

  const passo = (LARGURA - 2 * MARGEM) / (dias.length - 1);
  const x = (i) => MARGEM + i * passo;
  const y = (v) => TOPO + ((maximo - v) / (maximo - minimo)) * (BASE - TOPO);

  // Em degraus: o saldo muda no dia do movimento e fica igual até o próximo.
  const pontos = dias.flatMap((d, i) => (d.saldo === null ? [] : [[x(i), y(d.saldo)]]));
  const linha = pontos
    .map(([px, py], i) => (i === 0 ? `M${px.toFixed(1)} ${py.toFixed(1)}` : `H${px.toFixed(1)} V${py.toFixed(1)}`))
    .join(' ');
  const area = `${linha} L${pontos[pontos.length - 1][0].toFixed(1)} ${BASE} L${pontos[0][0].toFixed(1)} ${BASE} Z`;

  const iMenor = dias.indexOf(menor);
  const iHoje = hoje ? dias.indexOf(hoje) : -1;
  const total = dias.length;

  const marcaLinha = s('line', { y1: TOPO - 4, y2: BASE, class: 'marcador-linha' });
  const marcaPonto = s('circle', { r: 4.5, class: 'marcador-ponto' });
  const marcador = s('g', { visibility: 'hidden' }, marcaLinha, marcaPonto);
  const leitura = h('p', { class: 'leitura', 'aria-live': 'polite' },
    h('span', { class: 'dica-leitura' }, 'Toque ou arraste no gráfico para ver o saldo de cada dia.'));

  const svg = s('svg', {
    viewBox: `0 0 ${LARGURA} ${ALTURA}`, class: 'grafico grafico-diario', role: 'img',
    'aria-label': `Saldo previsto dia a dia. Menor saldo no dia ${numeroDoDia(menor.data)}: ${formatarMoeda(menor.saldo)}.`,
  },
  s('path', { d: area, class: 'area-saldo' }),
  minimo < 0 && maximo > 0 ? s('line', { x1: 0, x2: LARGURA, y1: y(0), y2: y(0), class: 'linha-zero' }) : null,
  iHoje >= 0
    ? s('g', {},
      s('line', { x1: x(iHoje), x2: x(iHoje), y1: TOPO - 4, y2: BASE, class: 'linha-hoje' }),
      s('text', { x: x(iHoje), y: 10, 'text-anchor': ancora(iHoje, total), class: 'rotulo-grafico' }, 'hoje'))
    : null,
  s('path', { d: linha, class: 'linha-saldo' }),
  s('circle', {
    cx: x(iMenor), cy: y(menor.saldo), r: 4,
    class: menor.saldo < 0 ? 'ponto-menor ponto-negativo' : 'ponto-menor',
  }),
  marcador,
  [1, 8, 15, 22, total].map((d) => s('text', {
    x: x(d - 1), y: ALTURA - 6, 'text-anchor': ancora(d - 1, total), class: 'rotulo-grafico',
  }, String(d))),
  s('rect', { x: 0, y: 0, width: LARGURA, height: ALTURA, class: 'alvo' }));

  function mostrar(evento) {
    const caixa = svg.getBoundingClientRect();
    const vx = ((evento.clientX - caixa.left) / caixa.width) * LARGURA;
    const i = Math.max(0, Math.min(total - 1, Math.round((vx - MARGEM) / passo)));
    const dia = dias[i];
    if (dia.saldo === null) {
      marcador.setAttribute('visibility', 'hidden');
      leitura.replaceChildren(`${dataCurta(dia.data)}: antes do saldo inicial`);
      return;
    }
    marcaLinha.setAttribute('x1', x(i));
    marcaLinha.setAttribute('x2', x(i));
    marcaPonto.setAttribute('cx', x(i));
    marcaPonto.setAttribute('cy', y(dia.saldo));
    marcador.setAttribute('visibility', 'visible');
    leitura.replaceChildren(h('span', {},
      h('strong', {}, `${dataCurta(dia.data)}: `),
      h('strong', { class: dia.saldo < 0 ? 'negativo' : '' }, formatarMoeda(dia.saldo)),
      dia.entradas ? h('span', { class: 'entrada' }, `  + ${formatarMoeda(dia.entradas)}`) : null,
      dia.saidas ? h('span', { class: 'gasto' }, `  − ${formatarMoeda(dia.saidas)}`) : null));
  }
  svg.addEventListener('pointerdown', mostrar);
  svg.addEventListener('pointermove', mostrar);

  return h('div', { class: 'diario' },
    linhaResumo(`Menor saldo (dia ${numeroDoDia(menor.data)})`, formatarMoeda(menor.saldo),
      menor.saldo < 0 ? 'negativo' : ''),
    hoje ? linhaResumo('Hoje', formatarMoeda(hoje.saldo), hoje.saldo < 0 ? 'negativo' : '') : null,
    linhaResumo('Fim do mês', formatarMoeda(ultimo.saldo), ultimo.saldo < 0 ? 'negativo' : ''),
    svg,
    leitura);
}
