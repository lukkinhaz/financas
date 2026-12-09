// "Buscar do banco": conectar ao servidor, buscar as transações e revisar antes de importar.

import { h, abrirFolha, mensagem, confirmar } from '../ui.js';
import { gerarId } from '../dados.js';
import { formatarMoeda, formatarData, formatarMes } from '../formato.js';
import { prepararImportacao, aplicarImportacao, buscarDesde, mesFaturaDe } from '../banco.js';
import {
  lerConexao, salvarConexao, chamarServidor, enderecoValido, codigoValido,
} from '../conexao.js';
import { faixa, valorComSinal } from './comum.js';

const ddmm = (data) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Troca o conteúdo aceitando listas e vazios (replaceChildren não achata listas). */
function trocar(el, ...filhos) {
  el.replaceChildren(...filhos.flat(Infinity).filter((f) => f != null && f !== false));
}

function campo(rotulo, entrada, dica) {
  const erro = h('span', { class: 'campo-erro' });
  return {
    el: h('label', { class: 'campo' }, h('span', { class: 'campo-rotulo' }, rotulo), entrada,
      dica ? h('span', { class: 'campo-dica' }, dica) : null, erro),
    erro(msg) {
      erro.textContent = msg || '';
      if (msg) entrada.setAttribute('aria-invalid', 'true');
      else entrada.removeAttribute('aria-invalid');
    },
  };
}

/** Endereço do servidor curto, para mostrar. */
export function nomeServidor(conexao) {
  try {
    return new URL(conexao.endereco).host;
  } catch {
    return conexao.endereco;
  }
}

// ---------- conexão ----------

export function abrirFormConexao(ctx) {
  const atual = lerConexao();
  const entradaEndereco = h('input', {
    type: 'url', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    placeholder: 'https://financas-banco.….workers.dev', value: atual?.endereco ?? '',
  });
  const entradaCodigo = h('input', {
    type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    placeholder: atual ? 'deixe vazio para manter o atual' : 'mínimo 16 caracteres',
  });
  const cEndereco = campo('Endereço do servidor', entradaEndereco);
  const cCodigo = campo('Código de acesso', entradaCodigo, 'O mesmo cadastrado no servidor. Fica guardado só neste aparelho e não vai para o backup.');
  const retorno = h('div', {});
  const botaoSalvar = h('button', { type: 'submit', class: 'botao primario' }, 'Testar e salvar');

  async function desconectar() {
    const ok = await confirmar('Desconectar do servidor? O que já foi importado continua no app.', 'Desconectar');
    if (!ok) return;
    salvarConexao(null);
    folha.fechar();
    ctx.redesenhar();
  }

  async function enviar(evento) {
    evento.preventDefault();
    const endereco = enderecoValido(entradaEndereco.value);
    const codigo = entradaCodigo.value || atual?.codigo || '';
    cEndereco.erro(endereco ? '' : 'Informe um endereço https:// válido.');
    cCodigo.erro(codigoValido(codigo) ? '' : 'O código precisa ter pelo menos 16 caracteres.');
    if (!endereco || !codigoValido(codigo)) return;
    retorno.replaceChildren();
    botaoSalvar.disabled = true;
    botaoSalvar.textContent = 'Testando…';
    const conexao = { endereco, codigo };
    const r = await chamarServidor(conexao, '/status');
    botaoSalvar.disabled = false;
    botaoSalvar.textContent = 'Testar e salvar';
    if (!r.ok) {
      retorno.replaceChildren(faixa('erro', r.erro));
      return;
    }
    if (!salvarConexao(conexao)) {
      retorno.replaceChildren(faixa('erro', 'Este navegador não deixou guardar a conexão.'));
      return;
    }
    folha.fechar();
    ctx.redesenhar();
    const bancos = Array.isArray(r.corpo.bancos) ? r.corpo.bancos : [];
    const nomes = bancos.map((b) => String(b?.nome ?? 'Banco').slice(0, 40)).join(', ');
    const avisos = (Array.isArray(r.corpo.avisos) ? r.corpo.avisos : []).filter((a) => typeof a === 'string');
    await mensagem('Conectado',
      `${bancos.length ? `Bancos encontrados: ${nomes}.` : 'Nenhum banco cadastrado no servidor ainda.'}${avisos.length ? ` ${avisos.join(' ')}` : ''}`);
  }

  const folha = abrirFolha('Conectar ao banco',
    h('form', { class: 'form', novalidate: true, onsubmit: enviar },
      h('p', { class: 'dica' }, 'O app busca suas transações por um servidor seu, que guarda as chaves da Pluggy. Veja o passo a passo em servidor/LEIAME.md.'),
      cEndereco.el, cCodigo.el, retorno,
      h('div', { class: 'acoes' },
        atual ? h('button', { type: 'button', class: 'botao perigo', onclick: desconectar }, 'Desconectar') : null,
        botaoSalvar)));
  if (!atual) entradaEndereco.focus();
}

// ---------- busca e revisão ----------

function opcoesCategoria(dados, tipo, atual) {
  const select = h('select', { class: 'importar-categoria', 'aria-label': 'Categoria' },
    dados.categorias.filter((c) => c.tipo === tipo).map((c) => h('option', { value: c.id }, c.nome)));
  select.value = atual ?? '';
  return select;
}

function itemRevisao(ctx, r, aoMudar) {
  const t = r.transacao;
  const ehCompra = t.conta === 'cartao' && t.tipo === 'gasto';
  const n = t.cartao?.totalParcelas ?? 1;
  const chave = h('input', {
    type: 'checkbox', class: 'chave', checked: r.incluir, disabled: r.pendente,
    'aria-label': `Importar ${t.descricao || 'movimento'} de ${formatarMoeda(t.valor)}`,
    onchange: () => {
      r.incluir = chave.checked;
      li.classList.toggle('desligado', !r.incluir);
      aoMudar();
    },
  });
  const categoria = opcoesCategoria(ctx.dados, t.tipo, r.categoriaId);
  categoria.addEventListener('change', () => {
    r.categoriaId = categoria.value;
  });
  const sub = [ddmm(t.data), t.contaNome || (t.conta === 'cartao' ? 'Cartão' : 'Conta')];
  if (ehCompra) sub.push(`fatura de ${formatarMes(mesFaturaDe(ctx.dados, t))}`);
  if (t.pendente) sub.push('pendente');

  const notas = [];
  if (ehCompra && n > 1) {
    notas.push(`Entra como compra de ${n}× (${formatarMoeda(t.cartao.valorTotal ?? t.valor * n)}); o app cria as ${n} parcelas.`);
  }
  if (r.motivo) notas.push(r.motivo);

  const li = h('li', { class: `importar-item${r.incluir ? '' : ' desligado'}` },
    h('label', { class: 'importar-linha' },
      chave,
      h('span', { class: 'item-texto' },
        h('span', { class: 'item-titulo' }, t.descricao || '(sem descrição)', ' ',
          ehCompra && n > 1 ? h('span', { class: 'marcador parcela' }, `${t.cartao.parcela}/${n}`) : null),
        h('span', { class: 'item-sub' }, sub.join(' · '))),
      h('span', { class: `valor ${t.tipo}` }, valorComSinal(t.tipo, t.valor))),
    r.pendente ? null : categoria,
    notas.map((texto) => h('p', { class: 'importar-nota' }, texto)));
  return li;
}

function telaRevisao(ctx, corpo, folha, lista, avisos, desde) {
  const botao = h('button', { type: 'button', class: 'botao primario' });
  const atualizar = () => {
    const n = lista.filter((r) => r.incluir && !r.pendente).length;
    botao.textContent = n ? `Importar ${n}` : 'Concluir sem importar';
  };
  const dentro = lista.filter((r) => r.incluir);
  const fora = lista.filter((r) => !r.incluir);

  botao.addEventListener('click', async () => {
    const marcadas = lista.filter((r) => r.incluir && !r.pendente);
    const semCategoria = marcadas.filter((r) => !r.categoriaId).length;
    if (semCategoria) {
      await mensagem('Falta a categoria', `${plural(semCategoria, 'item marcado está', 'itens marcados estão')} sem categoria.`);
      return;
    }
    let entraram = 0;
    ctx.alterar((d) => {
      entraram = aplicarImportacao(d, lista, gerarId, new Date().toISOString());
    });
    folha.fechar();
    await mensagem('Pronto', entraram
      ? `${plural(entraram, 'item importado', 'itens importados')}. Os desmarcados não aparecem de novo nas próximas buscas.`
      : 'Nada importado. Os desmarcados não aparecem de novo nas próximas buscas.');
  });

  trocar(corpo,
    avisos.map((a) => faixa('alerta', a)),
    h('p', { class: 'dica' },
      `${plural(lista.length, 'movimento novo', 'movimentos novos')} desde ${formatarData(desde)}. `
      + 'Confira a categoria e desmarque o que não quiser.'),
    dentro.length
      ? h('section', { class: 'secao' }, h('h2', {}, `Para importar (${dentro.length})`),
        h('ul', { class: 'lista cartao importar-lista' }, dentro.map((r) => itemRevisao(ctx, r, atualizar))))
      : null,
    fora.length
      ? h('section', { class: 'secao' }, h('h2', {}, `Fora da importação (${fora.length})`),
        h('ul', { class: 'lista cartao importar-lista' }, fora.map((r) => itemRevisao(ctx, r, atualizar))))
      : null,
    h('div', { class: 'acoes importar-acoes' },
      h('button', { type: 'button', class: 'botao secundario', onclick: () => folha.fechar() }, 'Agora não'),
      botao),
  );
  atualizar();
}

/** Busca as transações novas no servidor e abre a revisão. */
export async function buscarDoBanco(ctx) {
  const conexao = lerConexao();
  if (!conexao) {
    abrirFormConexao(ctx);
    return;
  }
  const corpo = h('div', { class: 'importar' }, h('p', { class: 'carregando' }, 'Buscando no banco…'));
  const folha = abrirFolha('Buscar do banco', corpo);
  const desde = buscarDesde(ctx.dados, ctx.hoje);
  const r = await chamarServidor(conexao, `/transacoes?desde=${desde}`);
  if (!corpo.isConnected) return; // a folha foi fechada (ou trocada) enquanto buscava

  if (!r.ok) {
    trocar(corpo, faixa('erro', r.erro),
      h('div', { class: 'acoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => abrirFormConexao(ctx) }, 'Ajustar conexão'),
        h('button', { type: 'button', class: 'botao primario', onclick: () => buscarDoBanco(ctx) }, 'Tentar de novo')));
    return;
  }
  const transacoes = Array.isArray(r.corpo.transacoes) ? r.corpo.transacoes : [];
  const avisos = (Array.isArray(r.corpo.avisos) ? r.corpo.avisos : [])
    .filter((a) => typeof a === 'string').map((a) => a.slice(0, 200)).slice(0, 5);
  const desdeReal = typeof r.corpo.desde === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.corpo.desde) ? r.corpo.desde : desde;
  const lista = prepararImportacao(ctx.dados, transacoes);

  if (!lista.length) {
    ctx.alterar((d) => {
      aplicarImportacao(d, [], gerarId, new Date().toISOString());
    });
    trocar(corpo,
      avisos.map((a) => faixa('alerta', a)),
      h('p', { class: 'vazio' }, `Nada novo desde ${formatarData(desdeReal)}.`),
      h('p', { class: 'dica centro' }, 'O banco atualiza uma vez por dia; compras de hoje podem aparecer só amanhã.'),
      h('div', { class: 'acoes' }, h('button', { type: 'button', class: 'botao primario', onclick: () => folha.fechar() }, 'OK')));
    return;
  }
  telaRevisao(ctx, corpo, folha, lista, avisos, desdeReal);
}
