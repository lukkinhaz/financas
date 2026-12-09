// Tela Ajustes: saldo inicial, contas fixas, categorias, cartão, backup, instalação e versão.

import { h, confirmar, mensagem } from '../ui.js';
import { lerBackup, dadosPadrao } from '../dados.js';
import { hojeLocal } from '../datas.js';
import { formatarMoeda, formatarData, formatarMes } from '../formato.js';
import { fazerBackup, escolherArquivoTexto } from '../backup.js';
import {
  abrirFormSaldoInicial, abrirFormFixa, abrirFormCategoria, abrirFormCartao, abrirFormEstimativa,
} from './formularios.js';

function textoEstimativa(dados) {
  const e = dados.estimativa ?? { modo: 'auto' };
  if (e.modo === 'fixo') return `estimar ${formatarMoeda(e.valor)} por mês`;
  if (e.modo === 'nenhum') return 'não estimar';
  return 'estimar pela média dos meses anteriores';
}
import { nomeCategoria, valorComSinal } from './comum.js';
import { lerConexao } from '../conexao.js';
import {
  abrirFormConexao, buscarDoBanco, nomeServidor, abrirConferir, resumoConferencia,
  abrirAcertarTudo, copiaAntesDoAcerto, desfazerAcerto, abrirRecomecar, guardarCopia,
} from './banco.js';

function linha(titulo, subtitulo, valor, onclick, classeValor = '') {
  return h('li', {},
    h('button', { type: 'button', class: 'item', onclick },
      h('span', { class: 'item-texto' },
        h('span', { class: 'item-titulo' }, titulo),
        subtitulo ? h('span', { class: 'item-sub' }, subtitulo) : null),
      valor != null ? h('span', { class: `valor ${classeValor}` }, valor) : null,
      h('span', { class: 'seta', 'aria-hidden': 'true' }, '›')));
}

function botaoAdicionar(texto, onclick) {
  return h('button', { type: 'button', class: 'botao-adicionar', onclick }, `+ ${texto}`);
}

function secao(titulo, ...conteudo) {
  return h('section', { class: 'secao' }, h('h2', {}, titulo), conteudo);
}

function quando(iso) {
  const d = new Date(iso);
  const hora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${formatarData(hojeLocal(d))} às ${hora}`;
}

async function importar(ctx) {
  const texto = await escolherArquivoTexto();
  if (texto == null) return;
  const r = lerBackup(texto);
  if (!r.ok) {
    await mensagem('Não foi possível importar', `${r.erro} Nada foi alterado.`);
    return;
  }
  const { lancamentos, comprasCartao, fixas, categorias } = r.resumo;
  const qtd = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const ok = await confirmar(
    `O backup tem ${qtd(lancamentos, 'lançamento', 'lançamentos')}, `
    + `${qtd(comprasCartao, 'compra no cartão', 'compras no cartão')}, ${qtd(fixas, 'conta fixa', 'contas fixas')} `
    + `e ${qtd(categorias, 'categoria', 'categorias')}. Substituir todos os dados atuais por ele?`,
    'Substituir',
  );
  if (ok) ctx.substituirDados(r.dados);
}

async function apagarTudo(ctx) {
  const ok = await confirmar(
    'Apagar todos os dados do app? Somem lançamentos, compras, parcelas, contas fixas, saldo inicial, '
    + 'categorias criadas e configurações: o app fica como novo. Se quiser guardar alguma coisa, exporte um backup antes.',
    'Apagar tudo',
  );
  if (!ok) return;
  if (!guardarCopia(ctx.dados)) {
    const seguir = await confirmar('Não consegui guardar uma cópia para desfazer. Apagar mesmo assim?', 'Apagar tudo');
    if (!seguir) return;
  }
  ctx.substituirDados(dadosPadrao());
  ctx.irPara('inicio');
  await mensagem('Pronto', 'Todos os dados foram apagados. Se foi sem querer, dá para desfazer em Ajustes → Apagar dados.');
}

function secaoApagar(ctx) {
  const copia = copiaAntesDoAcerto();
  return secao('Apagar dados',
    h('div', { class: 'cartao' },
      h('p', { class: 'dica' }, 'Apaga tudo o que está no app e deixa como novo. A conexão com o banco continua.'),
      copia
        ? h('ul', { class: 'lista' },
          linha('Desfazer a última mudança grande', `apagar tudo, acerto ou recomeço · ${quando(copia.em)}`, null, () => desfazerAcerto(ctx)))
        : null,
      h('div', { class: 'acoes' },
        h('button', { type: 'button', class: 'botao perigo', onclick: () => apagarTudo(ctx) }, 'Apagar todos os dados'))));
}

function textoConferencia({ repetidos, semConfirmacao }) {
  if (!repetidos && !semConfirmacao) return 'tudo certo';
  const partes = [];
  if (repetidos) partes.push(`${repetidos} ${repetidos === 1 ? 'repetido' : 'repetidos'}`);
  if (semConfirmacao) partes.push(`${semConfirmacao} sem confirmação`);
  return partes.join(' · ');
}

function secaoBanco(ctx) {
  const conexao = lerConexao();
  if (!conexao) {
    return secao('Banco (Open Finance)',
      h('p', { class: 'dica' }, 'Traga as transações da sua conta e do cartão sem digitar. Você revisa antes de entrar.'),
      botaoAdicionar('Conectar ao banco', () => abrirFormConexao(ctx)));
  }
  const ultima = ctx.dados.banco?.ultimaBusca;
  return secao('Banco (Open Finance)',
    h('ul', { class: 'lista cartao' },
      linha('Acertar tudo com o banco', 'junta repetidos, confirma o que você lançou e deixa o saldo igual ao do banco',
        null, () => abrirAcertarTudo(ctx)),
      linha('Buscar do banco', ultima ? `última busca: ${quando(ultima)}` : 'nenhuma busca ainda',
        null, () => buscarDoBanco(ctx)),
      linha('Conferir com o banco', textoConferencia(resumoConferencia(ctx)), null, () => abrirConferir(ctx)),
      linha('Recomeçar só com o banco', 'apaga seus lançamentos e deixa só o que está no banco',
        null, () => abrirRecomecar(ctx)),
      linha('Servidor', nomeServidor(conexao), null, () => abrirFormConexao(ctx))));
}

export function telaAjustes(ctx) {
  const { dados } = ctx;
  const saldo = dados.saldoInicial;
  const categorias = (tipo) => dados.categorias.filter((c) => c.tipo === tipo);

  return h('div', { class: 'tela' },
    secao('Saldo inicial',
      h('ul', { class: 'lista cartao' },
        linha(saldo ? formatarMoeda(saldo.valor) : 'Não definido',
          saldo ? `no início de ${formatarData(saldo.data)}` : 'Toque para informar quanto você tem',
          null, () => abrirFormSaldoInicial(ctx)))),

    secao('Contas fixas e salário',
      dados.fixas.length
        ? h('ul', { class: 'lista cartao' }, dados.fixas.map((f) => linha(
          f.descricao,
          `dia ${f.dia} · ${nomeCategoria(dados, f.categoriaId)}${f.fim ? ` · até ${formatarMes(f.fim)}` : ''}`,
          valorComSinal(f.tipo, f.valor), () => abrirFormFixa(ctx, f.id), f.tipo)))
        : h('p', { class: 'dica' }, 'Cadastre aluguel, salário, assinaturas e o que se repete todo mês.'),
      botaoAdicionar('Adicionar conta fixa', () => abrirFormFixa(ctx))),

    secao('Categorias de gasto',
      h('ul', { class: 'lista cartao' }, categorias('gasto').map((c) => linha(
        c.nome, c.limite ? `limite ${formatarMoeda(c.limite)} por mês` : 'sem limite',
        null, () => abrirFormCategoria(ctx, 'gasto', c.id)))),
      botaoAdicionar('Nova categoria de gasto', () => abrirFormCategoria(ctx, 'gasto'))),

    secao('Categorias de entrada',
      h('ul', { class: 'lista cartao' }, categorias('entrada').map((c) => linha(
        c.nome, null, null, () => abrirFormCategoria(ctx, 'entrada', c.id)))),
      botaoAdicionar('Nova categoria de entrada', () => abrirFormCategoria(ctx, 'entrada'))),

    secao('Cartão de crédito',
      h('ul', { class: 'lista cartao' },
        linha('Vencimento e limite',
          `dia ${dados.cartao.diaVencimento} de cada mês · ${dados.cartao.limite ? `limite ${formatarMoeda(dados.cartao.limite)}` : 'sem limite informado'}`,
          null, () => abrirFormCartao(ctx)))),

    secaoBanco(ctx),

    secao('Previsão',
      h('ul', { class: 'lista cartao' },
        linha('Gastos do dia a dia', textoEstimativa(dados), null, () => abrirFormEstimativa(ctx)))),

    secao('Backup',
      h('div', { class: 'cartao' },
        h('p', {}, dados.ultimoBackup ? `Último backup: ${quando(dados.ultimoBackup)}` : 'Nenhum backup feito ainda.'),
        h('p', { class: 'dica' },
          'Seus dados ficam só neste aparelho. Se o app for apagado ou o iPhone trocado, só o backup recupera.'),
        h('div', { class: 'acoes' },
          h('button', { type: 'button', class: 'botao secundario', onclick: () => importar(ctx) }, 'Importar'),
          h('button', { type: 'button', class: 'botao primario', onclick: () => fazerBackup(ctx) }, 'Exportar')))),

    secaoApagar(ctx),

    secao('Como instalar no iPhone',
      h('ol', { class: 'cartao passos' },
        h('li', {}, 'Abra o endereço do app no Safari.'),
        h('li', {}, 'Toque em Compartilhar (o quadrado com a seta para cima).'),
        h('li', {}, 'Escolha "Adicionar à Tela de Início" e confirme.'),
        h('li', {}, 'Abra sempre pelo ícone. O que for lançado no Safari fica separado do app instalado.'))),

    h('p', { class: 'rodape' }, `Minhas Finanças · versão ${ctx.versao}`));
}
