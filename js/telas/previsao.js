// Tela Previsão: quanto vai sobrar em cada mês (com o dia a dia estimado), a conta que leva
// a esse valor, o saldo dia a dia e o saldo previsto nos próximos 12 meses.

import { h, s, abrirFolha } from '../ui.js';
import { previsao } from '../calculos.js';
import { projecao, estimativaMensal } from '../projecao.js';
import { mesDe, somarMeses, fimDoMes, dataNoMes } from '../datas.js';
import { formatarMoeda, formatarMes, formatarMesLongo, formatarData, MESES_CURTOS, MESES_LONGOS } from '../formato.js';
import { capitalizar, linhaResumo, valorGrande, tituloSecao, botaoLink } from './comum.js';
import { itemMovimento } from './lancamentos.js';
import { blocoDiario } from './diario.js';
import { abrirFormEstimativa } from './formularios.js';

const nomeMes = (mes) => MESES_LONGOS[Number(mes.slice(5, 7)) - 1];
const curto = (mes) => MESES_CURTOS[Number(mes.slice(5, 7)) - 1];
const dataCurta = (data) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;

function valorCurto(v) {
  const reais = Math.abs(v) / 100;
  const sinal = v < 0 ? '−' : '';
  if (reais >= 1000) return `${sinal}${(reais / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return `${sinal}${Math.round(reais)}`;
}

/** Barras da sobra de cada mês; o mês escolhido fica em destaque. */
function graficoSobra(meses, ativo, aoTocar) {
  const L = 340;
  const topo = 20;
  const base = 118;
  const valores = meses.map((m) => m.sobra);
  const max = Math.max(0, ...valores);
  const min = Math.min(0, ...valores);
  const faixa = max - min || 1;
  const y = (v) => topo + ((max - v) / faixa) * (base - topo);
  const y0 = y(0);
  const passo = L / meses.length;
  const larg = Math.min(34, passo * 0.6);

  return s('svg', { viewBox: `0 0 ${L} 150`, class: 'grafico', role: 'img', 'aria-label': 'Sobra prevista em cada mês' },
    s('line', { x1: 0, x2: L, y1: y0, y2: y0, class: 'linha-zero' }),
    meses.map((m, i) => {
      const x = i * passo + (passo - larg) / 2;
      const yv = y(m.sobra);
      const alt = Math.max(Math.abs(yv - y0), 3);
      const neg = m.sobra < 0;
      return s('g', { class: `barra-grupo ${m.mes === ativo ? 'ativa' : ''}`, onclick: () => aoTocar(m.mes) },
        s('title', {}, `${nomeMes(m.mes)}: ${formatarMoeda(m.sobra)}`),
        s('rect', { x: i * passo, y: 0, width: passo, height: 150, class: 'alvo' }),
        s('rect', { x, y: neg ? y0 : y0 - alt, width: larg, height: alt, rx: 7, class: neg ? 'barra-neg' : 'barra-pos' }),
        s('text', {
          x: x + larg / 2, y: neg ? y0 - 5 : y0 - alt - 6, 'text-anchor': 'middle',
          class: `valor-grafico ${neg ? 'neg' : ''}`,
        }, valorCurto(m.sobra)),
        s('text', { x: x + larg / 2, y: 145, 'text-anchor': 'middle', class: 'rotulo-grafico' },
          Number(m.mes.slice(5, 7)) === 1 ? `${curto(m.mes)}/${m.mes.slice(2, 4)}` : curto(m.mes)));
    }));
}

function avisoMes(ctx, meses, selecionar) {
  const saldoNegativo = meses.find((m) => m.saldoPrevisto < 0);
  const sobraNegativa = meses.find((m) => m.sobra < 0);
  let alvo = null;
  let texto = null;
  if (saldoNegativo) {
    alvo = saldoNegativo;
    texto = [h('b', {}, `Seu saldo fica negativo em ${nomeMes(alvo.mes)}`),
      ` (${formatarMoeda(alvo.saldoPrevisto)} no fim do mês). Toque para ver o mês.`];
  } else if (sobraNegativa) {
    alvo = sobraNegativa;
    texto = [h('b', {}, `${capitalizar(nomeMes(alvo.mes))} fica no vermelho (${formatarMoeda(alvo.sobra)}).`),
      ' As saídas previstas passam das entradas; o saldo guardado cobre a diferença. Toque para ver o mês.'];
  }
  if (!alvo) return null;
  return h('button', { type: 'button', class: 'aviso-mes', onclick: () => selecionar(alvo.mes) },
    h('span', { class: 'icone-aviso', 'aria-hidden': 'true' }, '⚠️'), h('span', {}, texto));
}

function linhaConta(nome, sub, valor, classeValor = '', classeLinha = '') {
  return h('div', { class: `linha-conta ${classeLinha}` },
    h('div', {}, h('div', { class: 'nome' }, nome), sub ? h('div', { class: 'sub' }, sub) : null),
    h('strong', { class: classeValor }, valor));
}

function textoEstimativa(ctx, est) {
  if (est.modo === 'nenhum') return 'não estimar';
  if (est.modo === 'fixo') return 'valor que você definiu';
  if (est.semHistorico) return 'sem histórico ainda: defina um valor';
  const [a, b] = [est.meses[0], est.meses[est.meses.length - 1]];
  return a === b ? `gasto lançado em ${curto(a)}` : `média de ${curto(a)} a ${curto(b)}`;
}

function contaDaSobra(ctx, m, est, aoVerMes) {
  const { dados } = ctx;
  const menos = (v) => `− ${formatarMoeda(v)}`;
  const vencFatura = dataNoMes(m.mes, dados.cartao.diaVencimento);
  const linhas = [
    linhaConta('Entradas previstas', 'salário, extras e o que já entrou', `+ ${formatarMoeda(m.entradas)}`, 'entrada'),
    m.fixas ? linhaConta('Contas fixas', 'aluguel, contas, assinaturas…', menos(m.fixas)) : null,
    m.cartao ? linhaConta('Fatura do cartão', `vence em ${formatarData(vencFatura)}`, menos(m.cartao)) : null,
    m.outrasParcelas ? linhaConta('Outras parcelas', 'boleto, carnê, crediário', menos(m.outrasParcelas)) : null,
    m.lancados ? linhaConta('Gastos já lançados', 'o que você lançou para este mês', menos(m.lancados)) : null,
    est.modo !== 'nenhum'
      ? h('div', { class: 'linha-conta' },
        h('div', {},
          h('div', { class: 'nome' }, 'Dia a dia ', h('span', { class: 'chip laranja' }, 'ESTIMADO')),
          h('div', { class: 'sub' }, textoEstimativa(ctx, est), ' · ',
            botaoLink('ajustar', () => abrirFormEstimativa(ctx)))),
        h('strong', {}, menos(m.estimado)))
      : null,
    linhaConta(m.sobra < 0 ? 'Falta no mês' : 'Sobra no mês', null, formatarMoeda(m.sobra),
      m.sobra < 0 ? 'negativo' : 'entrada', 'total-conta'),
  ];
  return h('section', { class: 'cartao conta-sobra' },
    h('h2', {}, 'Como chegamos nesse valor'),
    linhas,
    h('div', { style: 'margin-top:6px' }, botaoLink(`Ver tudo o que cai em ${nomeMes(m.mes)}`, aoVerMes)),
    est.modo === 'nenhum'
      ? h('p', { class: 'dica' }, 'A estimativa do dia a dia está desligada. ',
        botaoLink('Ligar', () => abrirFormEstimativa(ctx)))
      : null);
}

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
    blocoDiario(ctx, mes),
    h('p', { class: 'dica' }, 'Este gráfico mostra só o que já está lançado, sem a estimativa do dia a dia.'));
}

function abrirDetalhe(ctx, p, m) {
  const grupos = [
    ['Contas fixas', p.movimentos.filter((x) => x.origem === 'fixa')],
    ['Parcelas e cartão', p.movimentos.filter((x) => x.origem === 'parcela')],
    ['Lançamentos', p.movimentos.filter((x) => x.origem === 'lancamento')],
  ].filter(([, lista]) => lista.length > 0);

  const subtotal = (lista) => lista.reduce((t, x) => t + (x.tipo === 'entrada' ? x.valor : -x.valor), 0);

  abrirFolha(capitalizar(formatarMesLongo(p.mes)), h('div', { class: 'detalhe' },
    h('div', { class: 'cartao' },
      linhaResumo('Entradas', `+ ${formatarMoeda(p.entradas)}`, 'entrada'),
      linhaResumo('Saídas lançadas', `− ${formatarMoeda(p.saidas)}`, 'gasto'),
      m.estimado ? linhaResumo('Dia a dia estimado', `− ${formatarMoeda(m.estimado)}`, 'gasto') : null,
      linhaResumo('Saldo previsto no fim do mês', formatarMoeda(m.saldoPrevisto), m.saldoPrevisto < 0 ? 'negativo' : '')),
    h('div', { class: 'cartao' }, h('h2', {}, 'Dia a dia (só o lançado)'), blocoDiario(ctx, p.mes)),
    grupos.length === 0
      ? h('p', { class: 'vazio' }, 'Nada lançado para este mês.')
      : grupos.map(([titulo, lista]) => h('section', { class: 'grupo-dia' },
        h('h3', {}, `${titulo} · ${formatarMoeda(subtotal(lista))}`),
        h('ul', { class: 'lista cartao' }, lista.map((x) => itemMovimento(ctx, x, { comData: true })))))));
}

export function telaPrevisao(ctx) {
  const { dados, hoje } = ctx;
  const mesAtual = mesDe(hoje);
  const meses = projecao(dados, hoje, 12);
  const brutos = previsao(dados, mesAtual, 12);
  const est = estimativaMensal(dados, hoje);
  const seis = meses.slice(0, 6);

  let ativo = ctx.ui.mesPrevisao ?? mesAtual;
  if (!meses.some((m) => m.mes === ativo)) ativo = mesAtual;
  const i = meses.findIndex((m) => m.mes === ativo);
  const m = meses[i];
  const selecionar = (mes) => {
    ctx.ui.mesPrevisao = mes;
    ctx.redesenhar();
  };
  const detalhe = (k) => abrirDetalhe(ctx, brutos[k], meses[k]);
  const fim = fimDoMes(m.mes);
  const titulo = m.mes === mesAtual ? 'Neste mês' : `Em ${nomeMes(m.mes)}`;

  return h('div', { class: 'tela' },
    h('section', { class: 'cartao' },
      h('div', { class: 'nav-mes' }, h('h2', {}, 'Sobra prevista nos próximos 6 meses')),
      graficoSobra(seis, ativo, selecionar)),
    h('div', { class: `destaque ${m.sobra < 0 ? 'vermelho' : 'verde'}` },
      h('p', { class: 'rotulo' }, m.sobra < 0 ? `${titulo} vai faltar` : `${titulo} vai sobrar`),
      valorGrande(Math.abs(m.sobra)),
      h('p', { class: 'linha-extra' }, `Saldo previsto em ${dataCurta(fim)}: `, h('b', {}, formatarMoeda(m.saldoPrevisto)))),
    avisoMes(ctx, seis, selecionar),
    contaDaSobra(ctx, m, est, () => detalhe(i)),
    cartaoDiario(ctx),
    tituloSecao('Saldo previsto mês a mês'),
    h('ul', { class: 'lista cartao lista-meses' }, meses.map((x, k) => h('li', {},
      h('button', { type: 'button', class: 'item', onclick: () => detalhe(k) },
        h('span', { class: 'item-texto' },
          h('span', { class: 'item-titulo' }, capitalizar(formatarMes(x.mes))),
          h('span', { class: 'item-sub' },
            x.sobra < 0
              ? h('span', { class: 'gasto' }, `falta ${formatarMoeda(-x.sobra)} no mês`)
              : h('span', { class: 'entrada' }, `sobra ${formatarMoeda(x.sobra)} no mês`))),
        h('span', { class: `valor ${x.saldoPrevisto < 0 ? 'negativo' : ''}` }, formatarMoeda(x.saldoPrevisto)))))),
    h('p', { class: 'dica' },
      'A sobra é a conta do mês inteiro: entradas menos contas fixas, cartão, parcelas, gastos lançados e a '
      + 'estimativa do dia a dia. A estimativa cobre só o que você ainda não lançou naquele mês. '
      + 'O saldo previsto parte do seu saldo de hoje e desconta as estimativas mês a mês.'));
}
