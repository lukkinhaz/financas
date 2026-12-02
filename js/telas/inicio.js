// Tela Início: saldo de hoje, resumo do mês, limites e avisos.

import { h } from '../ui.js';
import { saldoEm, resumoMes, usoLimites } from '../calculos.js';
import { precisaBackup } from '../dados.js';
import { mesDe } from '../datas.js';
import { formatarMoeda, formatarMesLongo } from '../formato.js';
import { fazerBackup } from '../backup.js';
import { abrirFormSaldoInicial } from './formularios.js';
import { capitalizar, faixa, botaoLink, linhaResumo } from './comum.js';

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
  if (precisaBackup(ctx.dados)) {
    const texto = ctx.dados.ultimoBackup
      ? 'Seu último backup tem mais de 7 dias.'
      : 'Você ainda não fez nenhum backup. Os dados ficam só neste iPhone.';
    lista.push(faixa('alerta', texto, botaoLink('Fazer backup agora', () => fazerBackup(ctx))));
  }
  return lista;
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
  const diferenca = resumo.entradas - resumo.saidas;

  return h('div', { class: 'tela' },
    avisos(ctx),
    h('section', { class: 'cartao destaque' },
      h('p', { class: 'rotulo' }, 'Saldo de hoje'),
      h('p', { class: `saldo ${saldo < 0 ? 'negativo' : ''}` }, formatarMoeda(saldo))),
    h('section', { class: 'cartao' },
      h('h2', {}, capitalizar(formatarMesLongo(mes))),
      linhaResumo('Entradas', `+ ${formatarMoeda(resumo.entradas)}`, 'entrada'),
      linhaResumo('Gastos', `− ${formatarMoeda(resumo.saidas)}`, 'gasto'),
      linhaResumo('Diferença', formatarMoeda(diferenca), diferenca < 0 ? 'negativo' : ''),
      h('p', { class: 'dica' }, 'Inclui contas fixas e parcelas que ainda vão cair neste mês.')),
    h('section', { class: 'cartao' },
      h('h2', {}, 'Limites do mês'),
      limites.length
        ? limites.map(barraLimite)
        : h('p', { class: 'dica' }, 'Nenhum limite definido. Defina em Ajustes → Categorias de gasto.')));
}
