// Tela Cartão: limite usado, fatura de cada mês, o que já está comprometido e as compras da fatura.

import { h, s } from '../ui.js';
import { faturaDoMes, limiteCartao } from '../projecao.js';
import { proximoVencimento } from '../calculos.js';
import { somarMeses, dataNoMes } from '../datas.js';
import { formatarMoeda, formatarData, MESES_CURTOS, MESES_LONGOS } from '../formato.js';
import { abrirFormLancamento, abrirFormCartao } from './formularios.js';
import { botaoLink, nomeCategoria, tituloSecao } from './comum.js';
import { iconeCategoria } from './icones.js';

const nomeMes = (mes) => MESES_LONGOS[Number(mes.slice(5, 7)) - 1];
const curto = (mes) => MESES_CURTOS[Number(mes.slice(5, 7)) - 1];

/** Limite como o banco informou na última busca (um cartão só), ou null. */
function limiteDoBanco(dados) {
  const cartoes = dados.banco?.cartoes ?? [];
  if (cartoes.length !== 1) return null;
  const [c] = cartoes;
  if (!(c.limite > 0) || c.disponivel == null) return null;
  return { usado: c.limite - c.disponivel, limite: c.limite, disponivel: c.disponivel, nome: c.nome, em: dados.banco.cartoesEm };
}

/** Total da fatura fechada desse mês como o banco informou (um cartão só), ou null. */
function faturaDoBanco(dados, mes) {
  const cartoes = dados.banco?.cartoes ?? [];
  if (cartoes.length !== 1) return null;
  const f = (cartoes[0].faturas ?? []).find((x) => x.mes === mes);
  return f ? { valor: f.total, pagaEm: f.pagaEm ?? null, em: dados.banco.cartoesEm } : null;
}

function quandoCurto(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} às ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function cartaoVisual(ctx) {
  const { dados, hoje } = ctx;
  const doBanco = limiteDoBanco(dados);
  const l = doBanco ?? limiteCartao(dados, hoje);
  const pct = l.limite ? Math.min(100, Math.round((l.usado / l.limite) * 100)) : 0;
  return h('section', { class: 'cartao-credito' },
    h('p', { class: 'nome-cartao' }, doBanco ? `Cartão ${doBanco.nome}` : 'Cartão de crédito'),
    h('div', { class: 'chip-cartao' }),
    h('div', { class: 'limite-cartao' },
      l.limite
        ? [
          h('div', { class: 'linha' }, h('span', {}, 'Limite usado'),
            h('b', { class: 'num' }, `${formatarMoeda(l.usado)} de ${formatarMoeda(l.limite)}`)),
          h('div', {
            class: 'barra', role: 'progressbar', 'aria-label': 'Limite usado',
            'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct,
          }, h('div', { class: 'barra-preenchida', style: `width:${pct}%` })),
          h('div', { class: 'linha' },
            h('span', { class: 'num' }, l.disponivel < 0
              ? `Passou ${formatarMoeda(-l.disponivel)} do limite`
              : `Disponível ${formatarMoeda(l.disponivel)}`),
            h('span', {}, `vence dia ${dados.cartao.diaVencimento}`)),
          doBanco ? h('p', { class: 'fonte-limite' }, `segundo o banco · ${quandoCurto(doBanco.em)}`) : null,
        ]
        : [
          h('div', { class: 'linha' }, h('span', {}, 'Parcelas a pagar'), h('b', { class: 'num' }, formatarMoeda(l.usado))),
          h('div', { class: 'linha', style: 'margin-top:6px' },
            botaoLink('Informar o limite', () => abrirFormCartao(ctx)),
            h('span', {}, `vence dia ${dados.cartao.diaVencimento}`)),
        ]));
}

function barrasComprometido(ctx, mesInicial, mesAtivo) {
  const meses = Array.from({ length: 6 }, (_, i) => faturaDoMes(ctx.dados, somarMeses(mesInicial, i)));
  const max = Math.max(1, ...meses.map((m) => m.total));
  const L = 132;
  const passo = L / 6;
  const larg = 15;
  return h('div', { class: 'barras-mini' },
    s('svg', { viewBox: `0 0 ${L} 74`, role: 'img', 'aria-label': 'Fatura dos próximos 6 meses' },
      meses.map((m, i) => {
        const alt = Math.max(4, (m.total / max) * 54);
        const x = i * passo + (passo - larg) / 2;
        return s('g', {
          onclick: () => {
            ctx.ui.mesFatura = m.mes;
            ctx.redesenhar();
          },
        },
        s('title', {}, `${nomeMes(m.mes)}: ${formatarMoeda(m.total)}`),
        s('rect', { x, y: 58 - alt, width: larg, height: alt, rx: 4, class: m.mes === mesAtivo ? 'b ativa' : 'b' }),
        s('text', { x: x + larg / 2, y: 71, 'text-anchor': 'middle' }, curto(m.mes)));
      })),
    h('p', {}, 'faturas a seguir'));
}

function itemCompra(ctx, m) {
  const compra = ctx.dados.comprasCartao.find((c) => c.id === m.refId);
  const categoria = ctx.dados.categorias.find((c) => c.id === m.categoriaId);
  return h('li', {},
    h('button', {
      type: 'button', class: 'item', onclick: () => abrirFormLancamento(ctx, { origem: 'parcela', refId: m.refId }),
    },
    iconeCategoria(categoria),
    h('span', { class: 'item-texto' },
      h('span', { class: 'item-titulo' }, m.descricao || nomeCategoria(ctx.dados, m.categoriaId), ' ',
        m.totalParcelas > 1
          ? h('span', { class: 'chip laranja' }, `${m.parcela}/${m.totalParcelas}`)
          : h('span', { class: 'chip' }, 'à vista')),
      h('span', { class: 'item-sub' }, compra
        ? `comprado em ${formatarData(compra.dataCompra)}${compra.pendente ? ' · pendente no banco' : ''}` : '')),
    h('span', { class: 'valor' }, formatarMoeda(m.valor))));
}

export function telaCartao(ctx) {
  const { dados, hoje } = ctx;
  const dia = dados.cartao.diaVencimento;
  // Fatura atual = a que ainda está aberta. Se o banco já mostrou a do próximo vencimento como fechada
  // (ex.: fechou dia 3 e vence dia 10), a atual é a seguinte.
  const vence = proximoVencimento(hoje, dia);
  const proxima = faturaDoBanco(dados, vence) ? somarMeses(vence, 1) : vence;
  const mes = ctx.ui.mesFatura ?? proxima;
  const fatura = faturaDoMes(dados, mes);
  const doBanco = faturaDoBanco(dados, mes);
  const vencimento = dataNoMes(mes, dia);
  const venceu = vencimento < hoje;
  const ir = (m) => {
    ctx.ui.mesFatura = m;
    ctx.redesenhar();
  };

  const opcoes = [
    [somarMeses(proxima, -1), 'Anterior'],
    [proxima, 'Atual'],
    [somarMeses(proxima, 1), 'Seguinte'],
  ];

  return h('div', { class: 'tela' },
    cartaoVisual(ctx),
    h('div', { class: 'pilulas', role: 'tablist', 'aria-label': 'Fatura' },
      opcoes.map(([m, rotulo]) => h('button', {
        type: 'button', role: 'tab', class: m === mes ? 'ativa' : '', 'aria-selected': String(m === mes),
        onclick: () => ir(m),
      }, `${rotulo} · ${curto(m)}`))),
    h('section', { class: 'cartao fatura' },
      h('div', {},
        h('p', { class: 'rotulo' }, `Fatura de ${nomeMes(mes)} `,
          doBanco?.pagaEm ? h('span', { class: 'chip' }, 'PAGA')
            : venceu ? h('span', { class: 'chip' }, 'JÁ VENCEU') : h('span', { class: 'chip laranja' }, 'A PAGAR')),
        h('p', { class: 'total-fatura' }, formatarMoeda(fatura.total)),
        h('p', { class: 'rotulo' }, doBanco?.pagaEm
          ? `paga em ${formatarData(doBanco.pagaEm)} · vencia em ${formatarData(vencimento)}`
          : `${venceu ? 'venceu' : 'vence'} em ${formatarData(vencimento)}`),
        mes === proxima && dados.banco?.cartoesEm
          ? h('p', { class: 'fonte-limite' }, 'Fatura aberta: o banco manda as compras com até 1 dia de atraso, então pode faltar compra recente.')
          : null,
        doBanco && doBanco.valor !== fatura.total
          ? h('p', { class: 'fonte-limite' }, `fatura fechada no banco: ${formatarMoeda(doBanco.valor)}`)
          : null),
      barrasComprometido(ctx, proxima, mes)),
    tituloSecao('Compras nesta fatura',
      h('span', { class: 'dica', style: 'margin:0' }, `${fatura.itens.length} ${fatura.itens.length === 1 ? 'item' : 'itens'}`)),
    fatura.itens.length
      ? h('ul', { class: 'lista cartao' }, fatura.itens.map((m) => itemCompra(ctx, m)))
      : h('div', { class: 'cartao' }, h('p', { class: 'vazio' }, 'Nenhuma compra no cartão nesta fatura.')),
    h('p', { class: 'dica centro' },
      'As compras entram na fatura do mês escolhido ao lançar. Toque nas barras para ver outros meses.'));
}
