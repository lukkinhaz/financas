// Tela Início: saldo de hoje com a previsão do mês, entradas e saídas, o que vence na semana,
// gastos por categoria, limites e avisos.

import { h, s, confirmar } from '../ui.js';
import { saldoEm, resumoMes, usoLimites, saldoDiario } from '../calculos.js';
import { projecao, proximosVencimentos, gastosPorCategoria } from '../projecao.js';
import { precisaBackup } from '../dados.js';
import { mesDe, fimDoMes, somarDias } from '../datas.js';
import { formatarMoeda, formatarMesLongo, formatarDiaLista, MESES_LONGOS } from '../formato.js';
import { fazerBackup } from '../backup.js';
import { abrirFormSaldoInicial, abrirFormFixa, abrirFormLancamento } from './formularios.js';
import { faixa, botaoLink, nomeCategoria, valorGrande, tituloSecao } from './comum.js';
import { iconeCategoria, iconeLivre, corCategoria } from './icones.js';
import { abrirConferir, resumoConferencia } from './banco.js';
import { comparacaoSaldo, acertarSaldo } from '../banco.js';

function avisos(ctx) {
  const lista = [];
  if (!ctx.instalado) {
    lista.push(faixa('info',
      'Instale o app para seus dados ficarem guardados: no Safari, toque em Compartilhar → '
      + '"Adicionar à Tela de Início" e abra sempre pelo ícone. O que for lançado aqui no Safari '
      + 'fica separado do app instalado.'));
  }
  if (!ctx.dados.saldoInicial) {
    lista.push(faixa('info', 'Defina quanto você tem hoje na conta para o saldo ficar certo.',
      botaoLink('Definir saldo inicial', () => abrirFormSaldoInicial(ctx))));
  }
  const { repetidos } = resumoConferencia(ctx);
  if (repetidos) {
    lista.push(faixa('alerta',
      `${repetidos === 1 ? 'Um gasto está' : `${repetidos} gastos estão`} em dobro: o que você lançou e o que veio do banco.`,
      botaoLink('Conferir e juntar', () => abrirConferir(ctx))));
  }
  const saldo = comparacaoSaldo(ctx.dados, ctx.hoje);
  if (saldo && saldo.diferenca !== 0) {
    lista.push(faixa('alerta',
      `Seu saldo no banco é ${formatarMoeda(saldo.banco)}, e no app está ${formatarMoeda(saldo.app)}.`,
      botaoLink('Acertar pelo banco', () => acertarPeloBanco(ctx, saldo))));
  }
  if (precisaBackup(ctx.dados)) {
    const texto = ctx.dados.ultimoBackup
      ? 'Seu último backup tem mais de 7 dias.'
      : 'Você ainda não fez nenhum backup. Os dados ficam só neste iPhone.';
    lista.push(faixa('alerta', texto, botaoLink('Fazer backup agora', () => fazerBackup(ctx))));
  }
  return lista;
}

async function acertarPeloBanco(ctx, saldo) {
  const repetidos = resumoConferencia(ctx).repetidos;
  const texto = `O saldo de hoje no app passa a ser ${formatarMoeda(saldo.banco)}, igual ao banco. `
    + 'Só o saldo inicial muda; seus lançamentos ficam como estão.'
    + (repetidos ? ' Antes, vale juntar os gastos em dobro (aviso acima), senão a diferença volta.' : '');
  if (!(await confirmar(texto, 'Acertar', { perigo: false }))) return;
  ctx.alterar((d) => acertarSaldo(d, saldo.banco, ctx.hoje));
}

/** Linha do saldo dia a dia do mês, desenhada no fundo do cartão de saldo. */
function faisca(ctx, mes) {
  const dias = saldoDiario(ctx.dados, mes);
  const pontos = dias.map((d, i) => [i, d.saldo]).filter(([, v]) => v !== null);
  if (pontos.length < 2) return null;
  const L = 340;
  const A = 56;
  const valores = pontos.map(([, v]) => v);
  const max = Math.max(...valores);
  const min = Math.min(...valores);
  const faixaV = max - min || 1;
  const x = (i) => (i / (dias.length - 1)) * L;
  const y = (v) => 8 + ((max - v) / faixaV) * (A - 16);
  const linha = pontos
    .map(([i, v], k) => (k === 0 ? `M${x(i).toFixed(1)} ${y(v).toFixed(1)}` : `H${x(i).toFixed(1)} V${y(v).toFixed(1)}`))
    .join(' ');
  const ultimo = pontos[pontos.length - 1];
  const area = `${linha} H${x(ultimo[0]).toFixed(1)} V${A} H${x(pontos[0][0]).toFixed(1)} Z`;
  const iHoje = dias.findIndex((d) => d.data === ctx.hoje && d.saldo !== null);
  return s('svg', { viewBox: `0 0 ${L} ${A}`, preserveAspectRatio: 'none', class: 'faisca', 'aria-hidden': 'true' },
    s('path', { d: area, class: 'area' }),
    s('path', { d: linha, class: 'linha', 'vector-effect': 'non-scaling-stroke' }),
    iHoje >= 0 ? s('circle', { cx: x(iHoje), cy: y(dias[iHoje].saldo), r: 4.5, class: 'ponto' }) : null);
}

function quandoVence(ctx, data) {
  if (data === ctx.hoje) return 'hoje';
  if (data === somarDias(ctx.hoje, 1)) return 'amanhã';
  return formatarDiaLista(data);
}

function itemVencimento(ctx, v) {
  const { dados } = ctx;
  let icone;
  let titulo;
  let chip = null;
  let abrir;
  if (v.tipo === 'fatura') {
    icone = iconeLivre('cartao', '#7c3aed');
    titulo = 'Fatura do cartão';
    chip = h('span', { class: 'chip' }, `${v.itens.length} ${v.itens.length === 1 ? 'item' : 'itens'}`);
    abrir = () => {
      ctx.ui.mesFatura = mesDe(v.data);
      ctx.irPara('cartao');
    };
  } else {
    const m = v.mov;
    icone = iconeCategoria(dados.categorias.find((c) => c.id === m.categoriaId));
    titulo = m.descricao || nomeCategoria(dados, m.categoriaId);
    chip = m.origem === 'fixa'
      ? h('span', { class: 'chip' }, 'FIXA')
      : h('span', { class: 'chip laranja' }, `${m.parcela}/${m.totalParcelas}`);
    abrir = m.origem === 'fixa'
      ? () => abrirFormFixa(ctx, m.refId)
      : () => abrirFormLancamento(ctx, { origem: 'parcela', refId: m.refId });
  }
  return h('li', {},
    h('button', { type: 'button', class: 'item', onclick: abrir },
      icone,
      h('span', { class: 'item-texto' },
        h('span', { class: 'item-titulo' }, titulo, ' ', chip),
        h('span', { class: 'item-sub' }, quandoVence(ctx, v.data))),
      h('span', { class: 'valor' }, formatarMoeda(v.valor))));
}

function rosca(ctx, mes) {
  const lista = gastosPorCategoria(ctx.dados, mes);
  const total = lista.reduce((t, x) => t + x.valor, 0);
  if (total === 0) return h('p', { class: 'vazio' }, 'Nenhum gasto neste mês ainda.');

  const fatias = lista.slice(0, 4).map((x) => ({
    nome: nomeCategoria(ctx.dados, x.categoriaId), valor: x.valor, cor: corCategoria(x.categoriaId),
  }));
  const resto = lista.slice(4).reduce((t, x) => t + x.valor, 0);
  if (resto > 0) fatias.push({ nome: 'Demais', valor: resto, cor: '#cbd0e1' });

  const R = 40;
  const C = 2 * Math.PI * R;
  let acumulado = 0;
  const arcos = fatias.map((f) => {
    const tam = (f.valor / total) * C;
    const arco = s('circle', {
      cx: 56, cy: 56, r: R, fill: 'none', stroke: f.cor, 'stroke-width': 15,
      'stroke-dasharray': `${Math.max(tam - (fatias.length > 1 ? 1.5 : 0), 0.5)} ${C}`,
      'stroke-dashoffset': -acumulado, transform: 'rotate(-90 56 56)',
    });
    acumulado += tam;
    return arco;
  });
  const pct = (v) => `${Math.round((v / total) * 100)}%`;
  const totalCurto = total >= 1000000 ? `R$ ${(total / 100000).toFixed(0)} mil` : formatarMoeda(total).replace(/,\d\d$/, '');

  return h('div', { class: 'rosca' },
    s('svg', { viewBox: '0 0 112 112', role: 'img', 'aria-label': `Gastos do mês: ${formatarMoeda(total)}` },
      arcos,
      s('text', { x: 56, y: 52, 'text-anchor': 'middle', class: 'centro-rotulo' }, 'gasto'),
      s('text', { x: 56, y: 67, 'text-anchor': 'middle', class: 'centro-valor' }, totalCurto)),
    h('div', { class: 'legenda' }, fatias.map((f) => h('div', {},
      h('i', { style: `background:${f.cor}` }),
      h('span', { class: 'nome' }, f.nome),
      h('strong', {}, pct(f.valor))))));
}

function barraLimite(l) {
  const pct = Math.round((l.uso / l.limite) * 100);
  return h('div', { class: `limite ${l.situacao}` },
    h('div', { class: 'limite-topo' },
      h('span', { class: 'limite-nome' }, l.nome),
      h('span', { class: 'limite-valores' }, `${formatarMoeda(l.uso)} de ${formatarMoeda(l.limite)}`)),
    h('div', {
      class: 'barra', role: 'progressbar', 'aria-label': l.nome,
      'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.min(pct, 100),
    }, h('div', { class: 'barra-preenchida', style: `width:${Math.min(pct, 100)}%` })),
    h('span', { class: 'limite-pct' }, l.situacao === 'estourado'
      ? `${pct}% · passou ${formatarMoeda(l.uso - l.limite)}`
      : `${pct}%`));
}

export function telaInicio(ctx) {
  const { dados, hoje } = ctx;
  const mes = mesDe(hoje);
  const saldo = saldoEm(dados, hoje);
  const resumo = resumoMes(dados, mes);
  const limites = usoLimites(dados, mes);
  const previsto = projecao(dados, hoje, 1)[0];
  const vencimentos = proximosVencimentos(dados, hoje);
  const fim = fimDoMes(mes);

  return h('div', { class: 'tela' },
    avisos(ctx),
    h('button', { type: 'button', class: `destaque ${saldo < 0 ? 'vermelho' : ''}`, onclick: () => ctx.irPara('previsao') },
      h('p', { class: 'rotulo' }, 'Saldo de hoje'),
      valorGrande(saldo),
      h('p', { class: 'linha-extra' },
        `Previsão para ${fim.slice(8, 10)}/${fim.slice(5, 7)}: `, h('b', {}, formatarMoeda(previsto.saldoPrevisto))),
      faisca(ctx, mes)),
    h('div', { class: 'minis' },
      h('div', { class: 'mini' }, h('span', { class: 'seta-mini entrada' }, '↓'),
        h('div', {}, h('span', {}, 'Entradas'), h('strong', { class: 'entrada' }, formatarMoeda(resumo.entradas)))),
      h('div', { class: 'mini' }, h('span', { class: 'seta-mini gasto' }, '↑'),
        h('div', {}, h('span', {}, 'Saídas'), h('strong', { class: 'gasto' }, formatarMoeda(resumo.saidas))))),

    tituloSecao('Vence nos próximos 7 dias'),
    vencimentos.length
      ? h('ul', { class: 'lista cartao' }, vencimentos.map((v) => itemVencimento(ctx, v)))
      : h('div', { class: 'cartao' }, h('p', { class: 'vazio' }, 'Nada vence nos próximos 7 dias.')),

    tituloSecao(`Gastos de ${MESES_LONGOS[Number(mes.slice(5, 7)) - 1]}`,
      botaoLink('Ver lançamentos', () => ctx.irPara('lancamentos'))),
    h('section', { class: 'cartao' }, rosca(ctx, mes)),

    limites.length
      ? [tituloSecao('Limites do mês'), h('section', { class: 'cartao' }, limites.map(barraLimite))]
      : null,
    h('p', { class: 'dica centro' }, `Entradas e saídas de ${formatarMesLongo(mes)}, incluindo contas fixas e parcelas que ainda vão cair.`));
}
