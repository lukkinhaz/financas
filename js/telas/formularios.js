// Formulários em folha inferior: lançamento/compra parcelada, conta fixa, categoria,
// saldo inicial e cartão.

import { h, abrirFolha, confirmar, mensagem } from '../ui.js';
import { lerValor, valorParaCampo, formatarMoeda, formatarMes } from '../formato.js';
import { dataValida, mesValido, mesDe, somarMeses } from '../datas.js';
import {
  valorParcelas, situacaoParcelas, primeiraParcelaDe, proximoVencimento,
} from '../calculos.js';
import { gerarId, categoriaEmUso, MAX_PARCELAS } from '../dados.js';
import { mediaDiaADia, recentes } from '../projecao.js';
import { iconeCategoria } from './icones.js';

// ---------- peças comuns ----------

function criarCampo(rotulo, entrada, dica, tag = 'label') {
  const textoRotulo = h('span', { class: 'campo-rotulo' }, rotulo);
  const textoErro = h('span', { class: 'campo-erro' });
  const el = h(tag, { class: 'campo' }, textoRotulo, entrada,
    dica ? h('span', { class: 'campo-dica' }, dica) : null, textoErro);
  return {
    el,
    entrada,
    rotular(texto) {
      textoRotulo.textContent = texto;
    },
    erro(msg) {
      textoErro.textContent = msg || '';
      if (msg) entrada.setAttribute('aria-invalid', 'true');
      else entrada.removeAttribute('aria-invalid');
    },
  };
}

function segmentado(nome, rotulo, opcoes, valor, aoMudar, classe = '') {
  return h('div', { class: `campo ${classe}` },
    rotulo ? h('span', { class: 'campo-rotulo' }, rotulo) : null,
    h('div', { class: 'segmentado', role: 'radiogroup', 'aria-label': rotulo || nome },
      opcoes.map(([v, texto]) => h('label', { class: 'segmento' },
        h('input', { type: 'radio', name: nome, value: v, checked: v === valor, onchange: () => aoMudar(v) }),
        h('span', {}, texto)))));
}

function entradaValor(centavos, placeholder = '0,00') {
  return h('input', {
    type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done',
    placeholder, value: centavos ? valorParaCampo(centavos) : '',
  });
}

function selectNumeros(de, ate, rotulo, valor) {
  const select = h('select', {},
    Array.from({ length: ate - de + 1 }, (_, i) => h('option', { value: String(de + i) }, rotulo(de + i))));
  select.value = String(valor);
  return select;
}

function preencherCategorias(select, dados, tipo, atual) {
  const categorias = dados.categorias.filter((c) => c.tipo === tipo);
  select.replaceChildren(
    h('option', { value: '' }, 'Escolha…'),
    ...categorias.map((c) => h('option', { value: c.id }, c.nome)),
  );
  select.value = categorias.some((c) => c.id === atual) ? atual : '';
}

/**
 * Grade de categorias com ícones (no lugar da lista de seleção).
 * O elemento funciona como um campo: `.value` lê e define a categoria escolhida.
 */
function gradeCategorias(dados) {
  const el = h('div', { class: 'grade-categorias', role: 'radiogroup', 'aria-label': 'Categoria', tabindex: '-1' });
  let valor = '';
  const marcar = () => {
    for (const b of el.children) b.setAttribute('aria-checked', String(b.dataset.id === valor));
  };
  Object.defineProperty(el, 'value', {
    get: () => valor,
    set: (v) => {
      valor = v;
      marcar();
    },
  });
  return {
    el,
    preencher(tipo, atual) {
      const categorias = dados.categorias.filter((c) => c.tipo === tipo);
      valor = categorias.some((c) => c.id === atual) ? atual : '';
      el.replaceChildren(...categorias.map((c) => h('button', {
        type: 'button', class: 'categoria-opcao', role: 'radio', dataset: { id: c.id },
        onclick: () => {
          el.value = c.id;
          el.removeAttribute('aria-invalid');
        },
      }, iconeCategoria(c), h('span', {}, c.nome))));
      marcar();
    },
  };
}

/** Mostra os erros nos campos; devolve true se não houver erro. */
function semErros(campos, erros) {
  let primeiro = null;
  for (const [chave, campo] of Object.entries(campos)) {
    campo.erro(erros[chave]);
    if (erros[chave] && !primeiro) primeiro = campo.entrada;
  }
  if (primeiro) primeiro.focus();
  return !primeiro;
}

function botoesAcao(aoExcluir, textoExcluir = 'Excluir', textoSalvar = 'Salvar') {
  return h('div', { class: 'acoes' },
    aoExcluir ? h('button', { type: 'button', class: 'botao perigo', onclick: aoExcluir }, textoExcluir) : null,
    h('button', { type: 'submit', class: 'botao primario' }, textoSalvar));
}

function salvarNaLista(lista, item) {
  const i = lista.findIndex((x) => x.id === item.id);
  if (i >= 0) lista[i] = item;
  else lista.push(item);
}

// ---------- lançamento / compra parcelada ----------

function textoParcelas(valorTotal, n) {
  const valores = valorParcelas(valorTotal, n);
  if (n === 1) return `1x de ${formatarMoeda(valores[0])}`;
  return valores[0] === valores[n - 1]
    ? `${n}x de ${formatarMoeda(valores[0])}`
    : `${n - 1}x de ${formatarMoeda(valores[0])} + 1x de ${formatarMoeda(valores[n - 1])}`;
}

/** item: { origem: 'lancamento' | 'parcela', refId } para editar; nada para um novo. */
export function abrirFormLancamento(ctx, item) {
  const dados = ctx.dados;
  let original = null;
  if (item) {
    const lista = item.origem === 'parcela' ? 'comprasCartao' : 'lancamentos';
    const obj = dados[lista].find((x) => x.id === item.refId);
    if (!obj) return;
    original = { lista, obj };
  }
  const compra = original?.lista === 'comprasCartao' ? original.obj : null;
  const situacao = compra ? situacaoParcelas(dados, compra, ctx.hoje) : null;

  let tipo = compra ? 'gasto' : (original?.obj.tipo ?? 'gasto');
  let forma = compra && compra.forma !== 'outro' ? 'cartao' : 'conta';
  let mesManual = Boolean(compra);
  let modoValor = compra && compra.parcelas > 1 && compra.valorTotal % compra.parcelas === 0 ? 'parcela' : 'total';
  const dataInicial = compra ? compra.dataCompra : (original?.obj.data ?? ctx.hoje);
  const valorInicial = compra
    ? (modoValor === 'parcela' ? compra.valorTotal / compra.parcelas : compra.valorTotal)
    : original?.obj.valor;

  const cValor = criarCampo('Valor', entradaValor(valorInicial));
  // Valor grande no topo, com "R$" ao lado.
  cValor.el.classList.add('valor-topo');
  const moeda = h('div', { class: 'moeda' }, h('span', { 'aria-hidden': 'true' }, 'R$'));
  cValor.entrada.replaceWith(moeda);
  moeda.append(cValor.entrada);
  // O campo cresce com o número, para o "R$" ficar colado nele.
  const ajustarLargura = () => {
    cValor.entrada.size = Math.max(4, cValor.entrada.value.length + 1);
  };
  cValor.entrada.addEventListener('input', ajustarLargura);
  ajustarLargura();
  const cData = criarCampo('Data', h('input', { type: 'date', value: dataInicial }));
  const grade = gradeCategorias(dados);
  const cCategoria = criarCampo('Categoria', grade.el, null, 'div');
  const cDescricao = criarCampo('Descrição',
    h('input', { type: 'text', maxlength: 80, placeholder: 'Opcional', value: original?.obj.descricao ?? '' }));
  const chkParcelado = h('input', { type: 'checkbox', checked: Boolean(compra && (compra.parcelas > 1 || compra.forma === 'outro')) });
  const cPagas = criarCampo('Já paguei',
    selectNumeros(0, MAX_PARCELAS - 1, (n) => (n === 1 ? '1 parcela' : `${n} parcelas`), situacao?.pagas ?? 0));
  const cFaltam = criarCampo('Faltam',
    selectNumeros(0, MAX_PARCELAS, (n) => (n === 1 ? '1 parcela' : `${n} parcelas`), situacao?.faltam ?? 2));
  const cDia = criarCampo('Dia de vencimento das parcelas',
    selectNumeros(1, 31, (n) => `Dia ${n}`, compra?.dia ?? Number(dataInicial.slice(8, 10))));
  const cMes = criarCampo('1ª parcela em', h('input', {
    type: 'month', value: situacao?.mes ?? somarMeses(mesDe(dataInicial), 1),
  }));
  const previa = h('p', { class: 'previa' });

  grade.preencher(tipo, original?.obj.categoriaId);

  // Atalhos: os últimos lançamentos do mesmo tipo (só ao lançar algo novo).
  const recentesEl = h('div', { class: 'recentes', 'aria-label': 'Lançar de novo' });
  function desenharRecentes() {
    const lista = original ? [] : recentes(dados, tipo);
    recentesEl.hidden = lista.length === 0;
    recentesEl.replaceChildren(...lista.map((r) => {
      const categoria = dados.categorias.find((c) => c.id === r.categoriaId);
      return h('button', {
        type: 'button', class: 'recente',
        onclick: () => {
          cValor.entrada.value = valorParaCampo(r.valor);
          ajustarLargura();
          grade.el.value = r.categoriaId;
          cDescricao.entrada.value = r.descricao;
          atualizar();
        },
      }, iconeCategoria(categoria), `${r.descricao || categoria?.nome || ''} ${formatarMoeda(r.valor).replace(/,00$/, '')}`);
    }));
  }

  const grupoPagamento = segmentado('pagamento', 'Como pagou',
    [['conta', 'Pix ou débito'], ['cartao', 'Cartão de crédito']], forma, (v) => {
      forma = v;
      atualizar();
    });
  const linhaParcelado = h('label', { class: 'campo-check' }, chkParcelado, h('span', {}, 'Parcelar'));
  const segValor = segmentado('modo-valor', 'Valor informado',
    [['parcela', 'De cada parcela'], ['total', 'Total da compra']], modoValor, (v) => {
      modoValor = v;
      atualizar();
    });
  const linhaContagem = h('div', { class: 'linha-dupla' }, cPagas.el, cFaltam.el);
  const grupoParcelas = h('div', { class: 'grupo-cartao' }, linhaContagem, segValor, cDia.el, cMes.el, previa);

  const parcelado = () => tipo === 'gasto' && chkParcelado.checked;
  const ehCompra = () => tipo === 'gasto' && (forma === 'cartao' || chkParcelado.checked);
  const diaVencimento = () => (forma === 'cartao' ? dados.cartao.diaVencimento : Number(cDia.entrada.value));
  const contagem = () => (parcelado()
    ? { pagas: Number(cPagas.entrada.value), faltam: Number(cFaltam.entrada.value) }
    : { pagas: 0, faltam: 1 });

  function valorTotalDigitado(n) {
    const valor = lerValor(cValor.entrada.value);
    if (valor == null) return null;
    return parcelado() && modoValor === 'parcela' ? valor * n : valor;
  }

  function atualizar() {
    const { pagas, faltam } = contagem();
    const n = pagas + faltam;

    grupoPagamento.hidden = tipo !== 'gasto';
    linhaParcelado.hidden = tipo !== 'gasto';
    grupoParcelas.hidden = !ehCompra();
    linhaContagem.hidden = !parcelado();
    segValor.hidden = !parcelado();
    cDia.el.hidden = !(parcelado() && forma === 'conta');

    if (!mesManual) {
      cMes.entrada.value = pagas > 0
        ? proximoVencimento(ctx.hoje, diaVencimento())
        : somarMeses(mesDe(dataValida(cData.entrada.value) ? cData.entrada.value : ctx.hoje), 1);
    }

    if (!parcelado()) cMes.rotular('Cai na fatura de');
    else if (pagas === 0) cMes.rotular('1ª parcela em');
    else if (faltam === 0) cMes.rotular('Última parcela foi em');
    else cMes.rotular('Próxima parcela em');

    if (parcelado()) cValor.rotular(modoValor === 'parcela' ? 'Valor de cada parcela' : 'Valor total da compra');
    else cValor.rotular(tipo === 'gasto' ? 'Quanto gastou' : 'Quanto entrou');
    if (botaoSalvar) botaoSalvar.textContent = tipo === 'gasto' ? 'Salvar gasto' : 'Salvar entrada';
    cData.rotular(ehCompra() ? 'Data da compra' : 'Data');

    const total = valorTotalDigitado(n);
    const mes = cMes.entrada.value;
    if (!ehCompra() || total == null || n < 1 || n > MAX_PARCELAS || total < n || !mesValido(mes)) {
      previa.textContent = '';
      return;
    }
    const dia = diaVencimento();
    if (!parcelado()) {
      previa.textContent = `Cai na fatura de ${formatarMes(mes)}, no dia ${dia}.`;
      return;
    }
    const partes = [`${textoParcelas(total, n)} (total ${formatarMoeda(total)}).`];
    if (faltam === 0) partes.push('Todas já pagas.');
    else {
      const periodo = faltam === 1
        ? `em ${formatarMes(mes)}`
        : `de ${formatarMes(mes)} a ${formatarMes(somarMeses(mes, faltam - 1))}`;
      partes.push(`${pagas > 0 ? `${pagas} já pagas; faltam` : 'Faltam'} ${faltam}, ${periodo}, no dia ${dia}.`);
    }
    previa.textContent = partes.join(' ');
  }

  for (const campo of [cValor.entrada]) campo.addEventListener('input', atualizar);
  for (const campo of [cPagas.entrada, cFaltam.entrada, cDia.entrada, chkParcelado]) {
    campo.addEventListener('change', atualizar);
  }
  cMes.entrada.addEventListener('change', () => {
    mesManual = true;
    atualizar();
  });
  cData.entrada.addEventListener('change', atualizar);

  async function excluir() {
    const n = compra?.parcelas;
    const pergunta = compra
      ? `Excluir a compra inteira (${n} ${n === 1 ? 'parcela' : 'parcelas'})?`
      : 'Excluir este lançamento?';
    if (!(await confirmar(pergunta))) return;
    ctx.alterar((d) => {
      d[original.lista] = d[original.lista].filter((x) => x.id !== original.obj.id);
    });
    folha.fechar();
  }

  function salvar(evento) {
    evento.preventDefault();
    const { pagas, faltam } = contagem();
    const n = pagas + faltam;
    const valor = lerValor(cValor.entrada.value);
    const total = valorTotalDigitado(n);
    const data = cData.entrada.value;
    const categoriaId = cCategoria.entrada.value;
    const mes = cMes.entrada.value;
    const comoCompra = ehCompra();

    const erros = {};
    if (valor == null) erros.valor = 'Informe um valor maior que zero.';
    else if (comoCompra && n >= 1 && total < n) erros.valor = 'Valor pequeno demais para esse número de parcelas.';
    if (!dataValida(data)) erros.data = 'Informe uma data válida.';
    if (!categoriaId) erros.categoria = 'Escolha uma categoria.';
    if (comoCompra) {
      if (n < 1) erros.faltam = 'Informe pelo menos 1 parcela.';
      else if (n > MAX_PARCELAS) erros.faltam = `No máximo ${MAX_PARCELAS} parcelas no total.`;
      if (!mesValido(mes)) erros.mes = 'Informe o mês.';
    }
    const campos = { valor: cValor, data: cData, categoria: cCategoria, faltam: cFaltam, mes: cMes };
    if (!semErros(campos, erros)) return;

    const id = original?.obj.id ?? gerarId();
    const descricao = cDescricao.entrada.value.trim();
    const marca = {
      ...(original?.obj.importado ? { importado: true } : {}),
      ...(original?.obj.confirmado ? { confirmado: true } : {}),
      ...(original?.obj.pendente ? { pendente: true } : {}),
    };
    // Parcelas já pagas (confirmadas pelo banco) continuam pagas ao editar uma compra fora do cartão.
    const pagamentos = forma !== 'cartao' && original?.obj.pagamentos?.length ? { pagamentos: original.obj.pagamentos } : {};
    ctx.alterar((d) => {
      d.lancamentos = d.lancamentos.filter((x) => x.id !== id);
      d.comprasCartao = d.comprasCartao.filter((x) => x.id !== id);
      if (comoCompra) {
        d.comprasCartao.push({
          id, valorTotal: total, parcelas: n, primeiraParcela: primeiraParcelaDe(pagas, faltam, mes),
          dataCompra: data, categoriaId, descricao,
          forma: forma === 'cartao' ? 'cartao' : 'outro',
          dia: forma === 'cartao' ? null : Number(cDia.entrada.value), ...marca, ...pagamentos,
        });
      } else {
        d.lancamentos.push({ id, tipo, valor, data, categoriaId, descricao, ...marca });
      }
    });
    folha.fechar();
  }

  const opcoesTipo = [['gasto', 'Gasto'], ['entrada', 'Entrada']];
  if (!original) opcoesTipo.push(['fixa', 'Fixa']);
  const botoes = botoesAcao(original ? excluir : null);
  const botaoSalvar = botoes.querySelector('[type="submit"]');

  const formulario = h('form', { class: 'formulario', novalidate: true, onsubmit: salvar },
    segmentado('tipo', '', opcoesTipo, tipo, (v) => {
      if (v === 'fixa') {
        abrirFormFixa(ctx);
        return;
      }
      tipo = v;
      grade.preencher(tipo, grade.el.value);
      desenharRecentes();
      atualizar();
    }, 'tipo-gasto'),
    cValor.el, recentesEl, cCategoria.el, cData.el, cDescricao.el,
    grupoPagamento, linhaParcelado, grupoParcelas,
    botoes);

  let titulo = 'Novo lançamento';
  if (compra) titulo = compra.forma === 'outro' ? 'Compra parcelada' : 'Compra no cartão';
  else if (original) titulo = 'Editar lançamento';
  const folha = abrirFolha(titulo, formulario);
  desenharRecentes();
  atualizar();
}

// ---------- conta fixa ----------

export function abrirFormFixa(ctx, id) {
  const dados = ctx.dados;
  const original = id ? dados.fixas.find((f) => f.id === id) : null;
  if (id && !original) return;

  let tipo = original?.tipo ?? 'gasto';
  const cDescricao = criarCampo('Descrição',
    h('input', { type: 'text', maxlength: 60, placeholder: 'Ex.: Aluguel, Salário', value: original?.descricao ?? '' }));
  const cValor = criarCampo('Valor', entradaValor(original?.valor));
  const cCategoria = criarCampo('Categoria', h('select'));
  const cDia = criarCampo('Dia do mês',
    selectNumeros(1, 31, (n) => `Dia ${n}`, original?.dia ?? Number(ctx.hoje.slice(8, 10))),
    'Em meses mais curtos, cai no último dia do mês.');
  const cInicio = criarCampo('Começa em', h('input', { type: 'month', value: original?.inicio ?? mesDe(ctx.hoje) }));
  const temFim = h('input', { type: 'checkbox', checked: Boolean(original?.fim) });
  const cFim = criarCampo('Termina em', h('input', { type: 'month', value: original?.fim ?? '' }),
    'Último mês em que ela acontece.');

  preencherCategorias(cCategoria.entrada, dados, tipo, original?.categoriaId);
  const atualizarFim = () => {
    cFim.el.hidden = !temFim.checked;
  };
  temFim.addEventListener('change', atualizarFim);
  atualizarFim();

  async function excluir() {
    const pergunta = 'Excluir a conta fixa? Ela some de todos os meses, inclusive dos que já passaram. '
      + 'Para só encerrar, use "Termina em".';
    if (!(await confirmar(pergunta))) return;
    ctx.alterar((d) => {
      d.fixas = d.fixas.filter((f) => f.id !== original.id);
    });
    folha.fechar();
  }

  function salvar(evento) {
    evento.preventDefault();
    const descricao = cDescricao.entrada.value.trim();
    const valor = lerValor(cValor.entrada.value);
    const categoriaId = cCategoria.entrada.value;
    const inicio = cInicio.entrada.value;
    const fim = temFim.checked ? cFim.entrada.value : null;

    const erros = {};
    if (!descricao) erros.descricao = 'Informe uma descrição.';
    if (valor == null) erros.valor = 'Informe um valor maior que zero.';
    if (!categoriaId) erros.categoria = 'Escolha uma categoria.';
    if (!mesValido(inicio)) erros.inicio = 'Informe o mês de início.';
    if (temFim.checked) {
      if (!mesValido(fim)) erros.fim = 'Informe o último mês.';
      else if (mesValido(inicio) && fim < inicio) erros.fim = 'O último mês não pode ser antes do início.';
    }
    const campos = { descricao: cDescricao, valor: cValor, categoria: cCategoria, inicio: cInicio, fim: cFim };
    if (!semErros(campos, erros)) return;

    ctx.alterar((d) => {
      salvarNaLista(d.fixas, {
        id: original?.id ?? gerarId(), tipo, descricao, valor, categoriaId,
        dia: Number(cDia.entrada.value), inicio, fim,
      });
    });
    folha.fechar();
  }

  const formulario = h('form', { class: 'formulario', novalidate: true, onsubmit: salvar },
    segmentado('tipo-fixa', 'Tipo', [['gasto', 'Gasto'], ['entrada', 'Entrada']], tipo, (v) => {
      tipo = v;
      preencherCategorias(cCategoria.entrada, dados, tipo, cCategoria.entrada.value);
    }),
    cDescricao.el, cValor.el, cCategoria.el, cDia.el, cInicio.el,
    h('label', { class: 'campo-check' }, temFim, h('span', {}, 'Tem mês para terminar')),
    cFim.el,
    botoesAcao(original ? excluir : null));

  const folha = abrirFolha(original ? 'Editar conta fixa' : 'Nova conta fixa', formulario);
}

// ---------- categoria ----------

export function abrirFormCategoria(ctx, tipo, id) {
  const dados = ctx.dados;
  const original = id ? dados.categorias.find((c) => c.id === id) : null;
  if (id && !original) return;

  const cNome = criarCampo('Nome', h('input', { type: 'text', maxlength: 30, value: original?.nome ?? '' }));
  const cLimite = criarCampo('Limite por mês', entradaValor(original?.limite, 'Sem limite'),
    'Deixe em branco para não ter limite.');

  async function excluir() {
    const mesmoTipo = dados.categorias.filter((c) => c.tipo === tipo).length;
    if (mesmoTipo <= 1) {
      await mensagem('Não dá para excluir', `É preciso ter pelo menos uma categoria de ${tipo}.`);
      return;
    }
    const uso = categoriaEmUso(dados, original.id);
    if (uso > 0) {
      await mensagem('Não dá para excluir',
        `Categoria em uso em ${uso} ${uso === 1 ? 'item' : 'itens'}. Mude esses itens para outra categoria antes.`);
      return;
    }
    if (!(await confirmar(`Excluir a categoria "${original.nome}"?`))) return;
    ctx.alterar((d) => {
      d.categorias = d.categorias.filter((c) => c.id !== original.id);
    });
    folha.fechar();
  }

  function salvar(evento) {
    evento.preventDefault();
    const nome = cNome.entrada.value.trim();
    const textoLimite = cLimite.entrada.value.trim();
    const limite = textoLimite ? lerValor(textoLimite) : null;

    const erros = {};
    if (!nome) erros.nome = 'Informe um nome.';
    else if (dados.categorias.some((c) => c.tipo === tipo && c.id !== original?.id
      && c.nome.toLocaleLowerCase('pt-BR') === nome.toLocaleLowerCase('pt-BR'))) {
      erros.nome = 'Já existe uma categoria com esse nome.';
    }
    if (tipo === 'gasto' && textoLimite && limite == null) {
      erros.limite = 'Informe um valor maior que zero ou deixe em branco.';
    }
    if (!semErros({ nome: cNome, limite: cLimite }, erros)) return;

    ctx.alterar((d) => {
      salvarNaLista(d.categorias, {
        id: original?.id ?? gerarId(), nome, tipo, limite: tipo === 'gasto' ? limite : null,
      });
    });
    folha.fechar();
  }

  const formulario = h('form', { class: 'formulario', novalidate: true, onsubmit: salvar },
    cNome.el,
    tipo === 'gasto' ? cLimite.el : null,
    botoesAcao(original ? excluir : null));

  const rotuloTipo = tipo === 'gasto' ? 'de gasto' : 'de entrada';
  const folha = abrirFolha(original ? `Categoria ${rotuloTipo}` : `Nova categoria ${rotuloTipo}`, formulario);
}

// ---------- saldo inicial ----------

export function abrirFormSaldoInicial(ctx) {
  const atual = ctx.dados.saldoInicial;
  let sinal = atual && atual.valor < 0 ? 'negativo' : 'positivo';

  const cValor = criarCampo('Valor', entradaValor(atual ? Math.abs(atual.valor) : null));
  const cData = criarCampo('Data', h('input', { type: 'date', value: atual?.data ?? ctx.hoje, max: ctx.hoje }),
    'Quanto havia na conta no início desse dia. Tudo é calculado a partir daí.');

  async function remover() {
    if (!(await confirmar('Remover o saldo inicial? O saldo passa a contar a partir de zero.', 'Remover'))) return;
    ctx.alterar((d) => {
      d.saldoInicial = null;
    });
    folha.fechar();
  }

  function salvar(evento) {
    evento.preventDefault();
    const valor = lerValor(cValor.entrada.value, { aceitarZeroENegativo: true });
    const data = cData.entrada.value;
    const erros = {};
    if (valor == null || valor < 0) erros.valor = 'Informe um valor (pode ser zero).';
    if (!dataValida(data)) erros.data = 'Informe uma data válida.';
    else if (data > ctx.hoje) erros.data = 'A data não pode ser no futuro.';
    if (!semErros({ valor: cValor, data: cData }, erros)) return;

    ctx.alterar((d) => {
      d.saldoInicial = { valor: sinal === 'negativo' && valor > 0 ? -valor : valor, data };
    });
    folha.fechar();
  }

  const formulario = h('form', { class: 'formulario', novalidate: true, onsubmit: salvar },
    segmentado('sinal', 'Situação da conta', [['positivo', 'Com saldo'], ['negativo', 'No negativo']], sinal,
      (v) => {
        sinal = v;
      }),
    cValor.el, cData.el,
    botoesAcao(atual ? remover : null, 'Remover'));

  const folha = abrirFolha('Saldo inicial', formulario);
}

// ---------- cartão ----------

export function abrirFormCartao(ctx) {
  const cDia = criarCampo('Dia de vencimento',
    selectNumeros(1, 31, (n) => `Dia ${n}`, ctx.dados.cartao.diaVencimento),
    'As parcelas saem da conta nesse dia. Mudar o dia move todas as parcelas, inclusive as já lançadas.');
  const cLimite = criarCampo('Limite do cartão', entradaValor(ctx.dados.cartao.limite, 'Sem limite'),
    'Opcional. Serve para mostrar quanto do limite ainda está livre.');

  function salvar(evento) {
    evento.preventDefault();
    const textoLimite = cLimite.entrada.value.trim();
    const limite = textoLimite ? lerValor(textoLimite) : null;
    const erros = {};
    if (textoLimite && limite == null) erros.limite = 'Informe um valor maior que zero ou deixe em branco.';
    if (!semErros({ limite: cLimite }, erros)) return;
    ctx.alterar((d) => {
      d.cartao.diaVencimento = Number(cDia.entrada.value);
      d.cartao.limite = limite;
    });
    folha.fechar();
  }

  const folha = abrirFolha('Cartão de crédito',
    h('form', { class: 'formulario', novalidate: true, onsubmit: salvar }, cDia.el, cLimite.el, botoesAcao(null)));
}

// ---------- estimativa do dia a dia (previsão) ----------

export function abrirFormEstimativa(ctx) {
  const atual = ctx.dados.estimativa ?? { modo: 'auto', valor: null };
  let modo = atual.modo;
  const media = mediaDiaADia(ctx.dados, ctx.hoje);
  const cValor = criarCampo('Quanto você gasta por mês no dia a dia', entradaValor(atual.valor ?? media?.valor),
    'Mercado, transporte, lanches, farmácia: o que não é conta fixa nem parcela.');
  const explicacao = h('p', { class: 'dica' });

  let textoMedia = 'Ainda não há um mês completo de lançamentos para calcular a média. Até lá, use um valor fixo.';
  if (media) {
    const [a, b] = [media.meses[0], media.meses[media.meses.length - 1]];
    const periodo = a === b ? formatarMes(a) : `${formatarMes(a)} a ${formatarMes(b)}`;
    textoMedia = `Média dos gastos que você lançou em ${periodo}: ${formatarMoeda(media.valor)} por mês.`;
  }

  function atualizar() {
    cValor.el.hidden = modo !== 'fixo';
    if (modo === 'auto') explicacao.textContent = textoMedia;
    else if (modo === 'fixo') explicacao.textContent = 'A previsão desconta esse valor todo mês, menos o que você já lançou.';
    else explicacao.textContent = 'A previsão considera só o que está lançado. A sobra dos próximos meses tende a parecer maior.';
  }

  function salvar(evento) {
    evento.preventDefault();
    const valor = lerValor(cValor.entrada.value);
    const erros = {};
    if (modo === 'fixo' && valor == null) erros.valor = 'Informe um valor maior que zero.';
    if (!semErros({ valor: cValor }, erros)) return;
    ctx.alterar((d) => {
      d.estimativa = { modo, valor: modo === 'fixo' ? valor : null };
    });
    folha.fechar();
  }

  const formulario = h('form', { class: 'formulario', novalidate: true, onsubmit: salvar },
    h('p', {}, 'Para prever quanto vai sobrar, o app estima o que você ainda vai gastar no dia a dia de cada mês.'),
    segmentado('modo-estimativa', 'Como estimar',
      [['auto', 'Pela média'], ['fixo', 'Valor fixo'], ['nenhum', 'Não estimar']], modo, (v) => {
        modo = v;
        atualizar();
      }),
    explicacao,
    cValor.el,
    botoesAcao(null));
  const folha = abrirFolha('Gastos do dia a dia', formulario);
  atualizar();
}
