// "Buscar do banco": conectar ao servidor, buscar as transações e revisar antes de importar.

import { h, abrirFolha, mensagem, confirmar } from '../ui.js';
import { gerarId, validarDados } from '../dados.js';
import { saldoEm } from '../calculos.js';
import { formatarMoeda, formatarData, formatarMes } from '../formato.js';
import {
  prepararImportacao, aplicarImportacao, buscarDesde, mesFaturaDe, atualizarCartoes, atualizarContas, acharDuplicados, juntarPar,
  marcarDiferentes, naoConfirmados, acertarTudo, recomecarPeloBanco, saldoIgualAoBanco,
} from '../banco.js';
import {
  lerConexao, salvarConexao, chamarServidor, enderecoValido, codigoValido,
} from '../conexao.js';
import { faixa, valorComSinal, nomeCategoria, capitalizar } from './comum.js';
import { abrirFormLancamento } from './formularios.js';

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
    placeholder: atual ? 'deixe vazio para manter o atual' : 'mínimo 12 caracteres',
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
    cCodigo.erro(codigoValido(codigo) ? '' : 'O código precisa ter pelo menos 12 caracteres.');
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
  const confirma = Boolean(r.par || r.fixa || r.parcela);
  const titulo = r.par
    ? (r.par.descricao || nomeCategoria(ctx.dados, r.categoriaId))
    : r.fixa ? r.fixa.descricao
      : r.parcela ? (r.parcela.descricao || nomeCategoria(ctx.dados, r.categoriaId)) : (t.descricao || '(sem descrição)');
  const chave = h('input', {
    type: 'checkbox', class: 'chave', checked: r.incluir, disabled: r.pendente,
    'aria-label': confirma ? `Juntar ${titulo} com o banco` : `Importar ${titulo} de ${formatarMoeda(t.valor)}`,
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
  const sub = [];
  if (confirma) sub.push(`banco: ${t.descricao || '(sem descrição)'}`);
  sub.push(ddmm(t.data), t.contaNome || (t.conta === 'cartao' ? 'Cartão' : 'Conta'));
  if (ehCompra) sub.push(`fatura de ${formatarMes(mesFaturaDe(ctx.dados, t))}`);
  if (t.pendente) sub.push('pendente');

  const notas = [];
  if (r.par) {
    const seu = `Você lançou ${formatarMoeda(r.par.valor)}${r.par.parcelas > 1 ? ` em ${r.par.parcelas}×` : ''} em ${ddmm(r.par.data)}.`;
    const valorBanco = ehCompra && n > 1 ? (t.cartao.valorTotal ?? t.valor * n) : t.valor;
    const igual = valorBanco === r.par.valor && r.par.data === (ehCompra && n > 1 ? (t.cartao.dataCompra ?? t.data) : t.data);
    notas.push(igual ? `${seu} Confirmado pelo banco.` : `${seu} Fica o valor e a data do banco.`);
    notas.push('Desligue se forem coisas diferentes: aí o do banco entra como novo.');
  } else if (r.parcela) {
    const p = r.parcela;
    notas.push(`Parcela ${p.n}/${p.total} de ${formatarMoeda(p.valor)}, prevista para ${ddmm(p.data)}. Fica paga com a data e o valor do banco.`);
    notas.push('Desligue se forem coisas diferentes: aí o do banco entra como novo.');
  } else if (r.fixa) {
    notas.push(`É a conta fixa "${r.fixa.descricao}" deste mês (${formatarMoeda(r.fixa.valor)}). Nada novo entra.`);
    notas.push('Desligue se for outro gasto: aí entra como novo.');
  } else if (ehCompra && n > 1) {
    notas.push(`Entra como compra de ${n}× (${formatarMoeda(t.cartao.valorTotal ?? t.valor * n)}); o app cria as ${n} parcelas.`);
  }
  if (ehCompra && t.pendente) notas.push('Ainda em aberto na fatura. Entra agora e é atualizada quando o banco confirmar.');
  if (r.motivo) notas.push(r.motivo);

  const li = h('li', { class: `importar-item${r.incluir ? '' : ' desligado'}${confirma ? ' confirma' : ''}` },
    h('label', { class: 'importar-linha' },
      chave,
      h('span', { class: 'item-texto' },
        h('span', { class: 'item-titulo' }, titulo, ' ',
          ehCompra && n > 1 ? h('span', { class: 'marcador parcela' }, `${t.cartao.parcela}/${n}`) : null),
        h('span', { class: 'item-sub' }, sub.join(' · '))),
      h('span', { class: `valor ${t.tipo}` }, valorComSinal(t.tipo, t.valor))),
    r.pendente || r.fixa || r.parcela ? null : categoria,
    notas.map((texto) => h('p', { class: 'importar-nota' }, texto)));
  return li;
}

function secaoLista(titulo, itens, desenhar) {
  if (!itens.length) return null;
  return h('section', { class: 'secao' }, h('h2', {}, `${titulo} (${itens.length})`),
    h('ul', { class: 'lista cartao importar-lista' }, itens.map(desenhar)));
}

function contarRevisao(lista) {
  let novos = 0;
  let confirmados = 0;
  for (const r of lista) {
    if (r.pendente || r.atualiza) continue;
    if (r.par || r.fixa || r.parcela) {
      if (r.incluir) confirmados++;
      else novos++;
    } else if (r.incluir) {
      novos++;
    }
  }
  return { novos, confirmados };
}

function textoResultado({ novos, confirmados }) {
  const partes = [];
  if (confirmados) partes.push(plural(confirmados, 'lançamento seu confirmado', 'lançamentos seus confirmados'));
  if (novos) partes.push(plural(novos, 'novo', 'novos'));
  return partes.length ? partes.join(' e ') : 'nada novo';
}

function telaRevisao(ctx, corpo, folha, lista, avisos, desde) {
  const botao = h('button', { type: 'button', class: 'botao primario' });
  const atualizar = () => {
    const c = contarRevisao(lista);
    botao.textContent = c.novos || c.confirmados ? `Salvar (${textoResultado(c)})` : 'Concluir sem importar';
  };
  // Compras pendentes que o banco confirmou só são atualizadas: não aparecem na revisão.
  const visiveis = lista.filter((r) => !r.atualiza);
  const confirmam = visiveis.filter((r) => r.par || r.fixa || r.parcela);
  const novos = visiveis.filter((r) => !r.par && !r.fixa && !r.parcela && !r.motivo);
  const fora = visiveis.filter((r) => r.motivo);

  botao.addEventListener('click', async () => {
    const precisam = visiveis.filter((r) => !r.pendente && !((r.fixa || r.parcela) && r.incluir)
      && (r.incluir || r.par || r.fixa || r.parcela));
    const semCategoria = precisam.filter((r) => !r.categoriaId).length;
    if (semCategoria) {
      await mensagem('Falta a categoria', `${plural(semCategoria, 'item está', 'itens estão')} sem categoria.`);
      return;
    }
    let resultado = { novos: 0, confirmados: 0 };
    ctx.alterar((d) => {
      resultado = aplicarImportacao(d, lista, gerarId, new Date().toISOString());
      saldoIgualAoBanco(d, ctx.hoje);
    });
    folha.fechar();
    await mensagem('Pronto', `${capitalizar(textoResultado(resultado))}. Os descartados não aparecem de novo nas próximas buscas.`);
  });

  trocar(corpo,
    avisos.map((a) => faixa('alerta', a)),
    h('p', { class: 'dica' },
      `${plural(visiveis.length, 'movimento novo', 'movimentos novos')} no banco desde ${formatarData(desde)}. `
      + 'O que bate com um lançamento seu confirma o seu, sem duplicar.'),
    secaoLista('Confirmam o que você lançou', confirmam, (r) => itemRevisao(ctx, r, atualizar)),
    secaoLista('Novos no banco', novos, (r) => itemRevisao(ctx, r, atualizar)),
    secaoLista('Fora da importação', fora, (r) => itemRevisao(ctx, r, atualizar)),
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
  const agora = new Date().toISOString();
  ctx.alterar((d) => {
    atualizarCartoes(d, r.corpo.cartoes, agora);
    atualizarContas(d, r.corpo.contas, agora);
  });
  const transacoes = Array.isArray(r.corpo.transacoes) ? r.corpo.transacoes : [];
  const avisos = (Array.isArray(r.corpo.avisos) ? r.corpo.avisos : [])
    .filter((a) => typeof a === 'string').map((a) => a.slice(0, 200)).slice(0, 5);
  const desdeReal = typeof r.corpo.desde === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.corpo.desde) ? r.corpo.desde : desde;
  const lista = prepararImportacao(ctx.dados, transacoes);

  if (!lista.some((x) => !x.atualiza)) {
    ctx.alterar((d) => {
      aplicarImportacao(d, lista, gerarId, agora);
      saldoIgualAoBanco(d, ctx.hoje);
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

// ---------- conferir: repetidos e o que o banco ainda não confirmou ----------

function descreverRegistro(ctx, r) {
  const o = r.obj;
  if (r.lista === 'parcela') {
    const p = r.parcela;
    return {
      titulo: p.descricao || nomeCategoria(ctx.dados, o.categoriaId),
      sub: `parcela ${p.n}/${p.total} · prevista ${ddmm(p.data)} · ${formatarMoeda(p.valor)}`,
    };
  }
  const ehCompra = r.lista === 'comprasCartao';
  const valor = ehCompra ? o.valorTotal : o.valor;
  const data = ehCompra ? o.dataCompra : o.data;
  const parcelas = ehCompra && o.parcelas > 1 ? ` em ${o.parcelas}×` : '';
  return {
    titulo: o.descricao || nomeCategoria(ctx.dados, o.categoriaId),
    sub: `${ddmm(data)} · ${formatarMoeda(valor)}${parcelas}${ehCompra ? ' · cartão' : ''}`,
  };
}

function cartaoPar(ctx, par, aoResolver) {
  const banco = descreverRegistro(ctx, par.banco);
  const meu = par.tipo === 'fixa'
    ? { titulo: par.fixa.descricao, sub: `conta fixa · todo dia ${par.fixa.dia} · ${formatarMoeda(par.fixa.valor)}` }
    : par.tipo === 'parcela'
      ? descreverRegistro(ctx, { lista: 'parcela', obj: {}, parcela: par.parcela })
      : descreverRegistro(ctx, par.meu);
  const linha = (rotulo, x) => h('div', { class: 'par-linha' },
    h('span', { class: 'par-rotulo' }, rotulo),
    h('span', { class: 'item-texto' }, h('span', { class: 'item-titulo' }, x.titulo), h('span', { class: 'item-sub' }, x.sub)));
  return h('li', { class: 'par' },
    linha(par.tipo === 'fixa' ? 'Sua fixa' : par.tipo === 'parcela' ? 'Sua parcela' : 'Você lançou', meu),
    linha('Do banco', banco),
    h('p', { class: 'importar-nota' }, par.tipo === 'fixa'
      ? 'Juntar apaga o do banco: a conta fixa já conta todo mês.'
      : par.tipo === 'parcela'
        ? 'Juntar marca a parcela como paga, com a data e o valor do banco, e apaga o repetido.'
        : 'Juntar mantém o seu (descrição e categoria) com o valor e a data do banco, e apaga o repetido.'),
    h('div', { class: 'par-acoes' },
      h('button', { type: 'button', class: 'botao secundario', onclick: () => aoResolver('diferentes') }, 'São diferentes'),
      h('button', { type: 'button', class: 'botao primario', onclick: () => aoResolver('juntar') }, 'Juntar')));
}

/** Contagem para avisos: { repetidos, semConfirmacao }. */
export function resumoConferencia(ctx) {
  return { repetidos: acharDuplicados(ctx.dados).length, semConfirmacao: naoConfirmados(ctx.dados, ctx.hoje).length };
}

export function abrirConferir(ctx) {
  const corpo = h('div', { class: 'importar' });
  const folha = abrirFolha('Conferir com o banco', corpo);

  function desenhar() {
    const pares = acharDuplicados(ctx.dados);
    const pendentes = naoConfirmados(ctx.dados, ctx.hoje);
    const resolver = (par, acao) => {
      ctx.alterar((d) => {
        if (acao === 'juntar') juntarPar(d, par);
        else marcarDiferentes(d, par);
      });
      desenhar();
    };
    const juntarTodos = async () => {
      const ok = await confirmar(`Juntar os ${pares.length} pares? Fica o seu lançamento, com o valor e a data do banco.`,
        'Juntar todos', { perigo: false });
      if (!ok) return;
      ctx.alterar((d) => {
        for (const par of acharDuplicados(d)) juntarPar(d, par);
      });
      desenhar();
    };
    trocar(corpo,
      !pares.length && !pendentes.length
        ? h('p', { class: 'vazio' }, 'Tudo certo: nada repetido e nada esperando o banco.')
        : null,
      pares.length
        ? h('section', { class: 'secao' },
          h('h2', {}, `Repetidos (${pares.length})`),
          h('p', { class: 'dica' }, 'O mesmo gasto aparece duas vezes: o que você lançou e o que veio do banco.'),
          pares.length > 1
            ? h('button', { type: 'button', class: 'botao primario largo', onclick: juntarTodos }, `Juntar todos (${pares.length})`)
            : null,
          h('ul', { class: 'lista-pares' }, pares.map((par) => cartaoPar(ctx, par, (acao) => resolver(par, acao)))))
        : null,
      pendentes.length
        ? h('section', { class: 'secao' },
          h('h2', {}, `Ainda não apareceu no banco (${pendentes.length})`),
          h('p', { class: 'dica' }, 'Lançados por você há mais de 5 dias e sem confirmação. Pode ter sido em dinheiro, '
            + 'em outro banco, ou com valor ou data bem diferentes. Toque para conferir.'),
          h('ul', { class: 'lista cartao' }, pendentes.map((r) => {
            const x = descreverRegistro(ctx, r);
            return h('li', {}, h('button', {
              type: 'button', class: 'item',
              onclick: () => abrirFormLancamento(ctx, { origem: r.lista === 'lancamentos' ? 'lancamento' : 'parcela', refId: r.obj.id }),
            }, h('span', { class: 'item-texto' }, h('span', { class: 'item-titulo' }, x.titulo), h('span', { class: 'item-sub' }, x.sub)),
            h('span', { class: 'seta', 'aria-hidden': 'true' }, '›')));
          })))
        : null,
      h('div', { class: 'acoes' }, h('button', { type: 'button', class: 'botao secundario', onclick: () => folha.fechar() }, 'Fechar')));
  }
  desenhar();
}

// ---------- acertar tudo com o banco ----------

const CHAVE_ANTES = 'financas.antes-do-acerto';

/** Cópia dos dados de antes do último acerto, para desfazer: { em, dados } ou null. */
export function copiaAntesDoAcerto() {
  try {
    const c = JSON.parse(localStorage.getItem(CHAVE_ANTES) ?? 'null');
    return c && typeof c.em === 'string' && c.dados ? c : null;
  } catch {
    return null;
  }
}

export function guardarCopia(dados) {
  try {
    localStorage.setItem(CHAVE_ANTES, JSON.stringify({ em: new Date().toISOString(), dados }));
    return true;
  } catch {
    return false;
  }
}

export async function desfazerAcerto(ctx) {
  const c = copiaAntesDoAcerto();
  if (!c) return;
  const ok = await confirmar('Voltar os dados para como estavam antes da última mudança grande (apagar tudo, acerto ou recomeço)? '
    + 'O que você lançou depois disso se perde.', 'Desfazer', { perigo: false });
  if (!ok) return;
  const r = validarDados(c.dados);
  if (!r.ok) {
    await mensagem('Não foi possível desfazer', `${r.erro} Nada foi alterado.`);
    return;
  }
  ctx.substituirDados(r.dados);
  try {
    localStorage.removeItem(CHAVE_ANTES);
  } catch {
    // sem problema: a cópia só fica guardada
  }
  await mensagem('Pronto', 'Os dados voltaram para como estavam antes.');
}

function linhaResumo(texto) {
  return h('li', {}, texto);
}

/**
 * Busca os últimos 90 dias no banco e mostra o que o acerto vai fazer: juntar repetidos, confirmar o que
 * você lançou (inclusive parcelas pagas por Pix), incluir o que falta e deixar o saldo igual ao do banco.
 */
export async function abrirAcertarTudo(ctx) {
  const conexao = lerConexao();
  if (!conexao) {
    abrirFormConexao(ctx);
    return;
  }
  const corpo = h('div', { class: 'importar' }, h('p', { class: 'carregando' }, 'Buscando os últimos 90 dias no banco…'));
  const folha = abrirFolha('Acertar tudo com o banco', corpo);
  const r = await chamarServidor(conexao, '/transacoes');
  if (!corpo.isConnected) return;
  if (!r.ok) {
    trocar(corpo, faixa('erro', r.erro),
      h('div', { class: 'acoes' },
        h('button', { type: 'button', class: 'botao primario', onclick: () => abrirAcertarTudo(ctx) }, 'Tentar de novo')));
    return;
  }

  const agora = new Date().toISOString();
  const saldoAgora = saldoEm(ctx.dados, ctx.hoje);
  const copia = JSON.parse(JSON.stringify(ctx.dados));
  const resultado = acertarTudo(copia, r.corpo, ctx.hoje, agora, gerarId);
  const valido = validarDados(copia);
  if (!valido.ok) {
    trocar(corpo, faixa('erro', `Não deu para acertar: ${valido.erro} Nada foi alterado.`));
    return;
  }
  const { juntados, confirmados, novos, saldoBanco } = resultado;
  const saldoAntes = saldoAgora;
  const nada = !juntados && !confirmados && !novos && (saldoBanco == null || saldoAntes === saldoBanco);

  const aplicar = async () => {
    if (!guardarCopia(ctx.dados)) {
      const seguir = await confirmar('Não consegui guardar uma cópia para desfazer. Acertar mesmo assim?', 'Acertar', { perigo: false });
      if (!seguir) return;
    }
    ctx.substituirDados(valido.dados);
    folha.fechar();
    await mensagem('Pronto',
      `${saldoBanco != null ? `Saldo de hoje: ${formatarMoeda(saldoBanco)}, igual ao banco. ` : ''}`
      + 'Se algo ficou estranho, dá para desfazer em Ajustes → Apagar dados.');
    if (resultado.semBanco) abrirConferir(ctx);
  };

  const fazer = [];
  if (juntados) fazer.push(linhaResumo(`Juntar ${plural(juntados, 'lançamento repetido', 'lançamentos repetidos')} (fica o seu, com valor e data do banco).`));
  if (confirmados) fazer.push(linhaResumo(`Confirmar ${plural(confirmados, 'lançamento seu', 'lançamentos seus')} com o banco, inclusive parcelas pagas por Pix.`));
  if (novos) fazer.push(linhaResumo(`Incluir ${plural(novos, 'movimento do banco que faltava', 'movimentos do banco que faltavam')} (categoria sugerida ou "Outros").`));
  if (saldoBanco != null && saldoAntes !== saldoBanco) {
    fazer.push(linhaResumo(`Saldo de hoje: de ${formatarMoeda(saldoAntes)} para ${formatarMoeda(saldoBanco)}, igual ao banco.`));
  }

  trocar(corpo,
    (Array.isArray(r.corpo.avisos) ? r.corpo.avisos : []).filter((a) => typeof a === 'string').slice(0, 5)
      .map((a) => faixa('alerta', a.slice(0, 200))),
    nada
      ? h('p', { class: 'vazio' }, 'Já está tudo certo com o banco.')
      : [
        h('p', { class: 'dica' }, 'O banco vale para o que já aconteceu; o app continua valendo para o que ainda vai vencer. O acerto vai:'),
        h('ul', { class: 'lista-resumo' }, fazer),
        h('p', { class: 'dica' }, 'Transferências entre suas contas, investimentos e o pagamento da fatura não entram '
          + '(a fatura já conta pelas compras). Antes de salvar, o app guarda uma cópia para você poder desfazer.'),
      ],
    h('div', { class: 'acoes importar-acoes' },
      h('button', { type: 'button', class: 'botao secundario', onclick: () => folha.fechar() }, nada ? 'OK' : 'Agora não'),
      nada ? null : h('button', { type: 'button', class: 'botao primario', onclick: aplicar }, 'Acertar tudo')));
}

// ---------- recomeçar só com o banco ----------

/**
 * Apaga todos os lançamentos e compras e deixa só o que está no banco (últimos 90 dias), com o saldo igual
 * ao do banco. Mostra o resumo antes; guarda uma cópia para desfazer.
 */
export async function abrirRecomecar(ctx) {
  const conexao = lerConexao();
  if (!conexao) {
    abrirFormConexao(ctx);
    return;
  }
  const corpo = h('div', { class: 'importar' }, h('p', { class: 'carregando' }, 'Buscando os últimos 90 dias no banco…'));
  const folha = abrirFolha('Recomeçar só com o banco', corpo);
  const r = await chamarServidor(conexao, '/transacoes');
  if (!corpo.isConnected) return;
  if (!r.ok) {
    trocar(corpo, faixa('erro', r.erro),
      h('div', { class: 'acoes' },
        h('button', { type: 'button', class: 'botao primario', onclick: () => abrirRecomecar(ctx) }, 'Tentar de novo')));
    return;
  }

  const agora = new Date().toISOString();
  const fixas = ctx.dados.fixas.length;
  let manterFixas = false;
  const simular = () => {
    const copia = JSON.parse(JSON.stringify(ctx.dados));
    const resumo = recomecarPeloBanco(copia, r.corpo, ctx.hoje, agora, gerarId, { manterFixas });
    return { resumo, valido: validarDados(copia) };
  };

  const desenhar = () => {
    const { resumo, valido } = simular();
    if (!valido.ok) {
      trocar(corpo, faixa('erro', `Não deu para recomeçar: ${valido.erro} Nada foi alterado.`));
      return;
    }
    const apagar = async () => {
      if (!guardarCopia(ctx.dados)) {
        const seguir = await confirmar('Não consegui guardar uma cópia para desfazer. Apagar mesmo assim?', 'Apagar');
        if (!seguir) return;
      }
      ctx.substituirDados(valido.dados);
      folha.fechar();
      await mensagem('Pronto',
        `Agora o app tem só o que está no banco${resumo.saldoBanco != null ? `, com saldo de ${formatarMoeda(resumo.saldoBanco)}` : ''}. `
        + 'Daqui pra frente, lance o que for novo. Se precisar, dá para desfazer em Ajustes → Apagar dados.');
    };
    const chave = h('input', {
      type: 'checkbox', class: 'chave', checked: manterFixas,
      onchange: () => {
        manterFixas = chave.checked;
        desenhar();
      },
    });
    trocar(corpo,
      h('p', { class: 'dica' }, 'Vai acontecer:'),
      h('ul', { class: 'lista-resumo' },
        linhaResumo(`Apagar ${plural(resumo.apagados, 'lançamento ou compra', 'lançamentos e compras')} do app `
          + `(${resumo.seus} lançados por você e ${resumo.apagados - resumo.seus} que vieram do banco antes).`),
        fixas
          ? linhaResumo(manterFixas
            ? `Manter ${plural(fixas, 'conta fixa', 'contas fixas')} (desligue abaixo para apagar).`
            : `Apagar ${plural(fixas, 'conta fixa', 'contas fixas')} (aluguel, dívidas, salário e o que se repete todo mês).`)
          : null,
        linhaResumo(`Trazer de novo do banco ${plural(resumo.trazidos, 'movimento', 'movimentos')} dos últimos 90 dias, com as compras parceladas do cartão.`),
        resumo.saldoBanco != null
          ? linhaResumo(`Saldo de hoje: ${formatarMoeda(resumo.saldoBanco)}, igual ao banco.`)
          : linhaResumo('O banco não informou o saldo da conta: confira o saldo inicial depois.'),
        linhaResumo('Categorias, cartão e configurações continuam.')),
      fixas
        ? h('label', { class: 'importar-linha' }, chave,
          h('span', { class: 'item-texto' },
            h('span', { class: 'item-titulo' }, `Manter as contas fixas e o salário (${fixas})`),
            h('span', { class: 'item-sub' }, manterFixas ? 'continuam na previsão dos próximos meses' : 'serão apagadas também')))
        : null,
      h('p', { class: 'dica' }, 'Antes de apagar, o app guarda uma cópia: dá para desfazer em Ajustes → Apagar dados.'),
      h('div', { class: 'acoes importar-acoes' },
        h('button', { type: 'button', class: 'botao secundario', onclick: () => folha.fechar() }, 'Cancelar'),
        h('button', { type: 'button', class: 'botao perigo', onclick: apagar }, 'Apagar e recomeçar')));
  };
  desenhar();
}
