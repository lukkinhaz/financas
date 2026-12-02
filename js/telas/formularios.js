// Formulários em folha inferior: lançamento/compra no cartão, conta fixa, categoria,
// saldo inicial e cartão.

import { h, abrirFolha, confirmar, mensagem } from '../ui.js';
import { lerValor, valorParaCampo, formatarMoeda, formatarMes } from '../formato.js';
import { dataValida, mesValido, mesDe, somarMeses } from '../datas.js';
import { valorParcelas } from '../calculos.js';
import { gerarId, categoriaEmUso } from '../dados.js';

// ---------- peças comuns ----------

function criarCampo(rotulo, entrada, dica) {
  const textoRotulo = h('span', { class: 'campo-rotulo' }, rotulo);
  const textoErro = h('span', { class: 'campo-erro' });
  const el = h('label', { class: 'campo' }, textoRotulo, entrada,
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

function segmentado(nome, rotulo, opcoes, valor, aoMudar) {
  return h('div', { class: 'campo' },
    h('span', { class: 'campo-rotulo' }, rotulo),
    h('div', { class: 'segmentado', role: 'radiogroup', 'aria-label': rotulo },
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

function botoesAcao(aoExcluir, textoExcluir = 'Excluir') {
  return h('div', { class: 'acoes' },
    aoExcluir ? h('button', { type: 'button', class: 'botao perigo', onclick: aoExcluir }, textoExcluir) : null,
    h('button', { type: 'submit', class: 'botao primario' }, 'Salvar'));
}

function salvarNaLista(lista, item) {
  const i = lista.findIndex((x) => x.id === item.id);
  if (i >= 0) lista[i] = item;
  else lista.push(item);
}

// ---------- lançamento / compra no cartão ----------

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
  const ehCompra = original?.lista === 'comprasCartao';

  let tipo = ehCompra ? 'gasto' : (original?.obj.tipo ?? 'gasto');
  let pagamento = ehCompra ? 'cartao' : 'conta';
  let primeiraManual = ehCompra;
  const dataInicial = ehCompra ? original.obj.dataCompra : (original?.obj.data ?? ctx.hoje);

  const cValor = criarCampo('Valor', entradaValor(ehCompra ? original.obj.valorTotal : original?.obj.valor));
  const cData = criarCampo('Data', h('input', { type: 'date', value: dataInicial }));
  const cCategoria = criarCampo('Categoria', h('select'));
  const cDescricao = criarCampo('Descrição',
    h('input', { type: 'text', maxlength: 80, placeholder: 'Opcional', value: original?.obj.descricao ?? '' }));
  const cParcelas = criarCampo('Parcelas',
    selectNumeros(1, 24, (n) => (n === 1 ? 'À vista (1x)' : `${n}x`), ehCompra ? original.obj.parcelas : 1));
  const cPrimeira = criarCampo('1ª parcela em', h('input', {
    type: 'month',
    value: ehCompra ? original.obj.primeiraParcela : somarMeses(mesDe(dataInicial), 1),
  }));
  const previa = h('p', { class: 'previa' });

  preencherCategorias(cCategoria.entrada, dados, tipo, original?.obj.categoriaId);

  const grupoPagamento = segmentado('pagamento', 'Forma de pagamento',
    [['conta', 'Pix / débito / dinheiro'], ['cartao', 'Cartão de crédito']], pagamento, (v) => {
      pagamento = v;
      atualizar();
    });
  const grupoCartao = h('div', { class: 'grupo-cartao' }, cParcelas.el, cPrimeira.el, previa);

  function noCartao() {
    return tipo === 'gasto' && pagamento === 'cartao';
  }

  function atualizar() {
    grupoPagamento.hidden = tipo !== 'gasto';
    grupoCartao.hidden = !noCartao();
    cValor.rotular(noCartao() ? 'Valor total da compra' : 'Valor');
    cData.rotular(noCartao() ? 'Data da compra' : 'Data');

    const valor = lerValor(cValor.entrada.value);
    const n = Number(cParcelas.entrada.value);
    const primeira = cPrimeira.entrada.value;
    if (!noCartao() || valor == null || valor < n || !mesValido(primeira)) {
      previa.textContent = '';
      return;
    }
    const valores = valorParcelas(valor, n);
    const iguais = valores[0] === valores[n - 1];
    const texto = iguais
      ? `${n}x de ${formatarMoeda(valores[0])}`
      : `${n - 1}x de ${formatarMoeda(valores[0])} + 1x de ${formatarMoeda(valores[n - 1])}`;
    const periodo = n === 1
      ? `em ${formatarMes(primeira)}`
      : `de ${formatarMes(primeira)} a ${formatarMes(somarMeses(primeira, n - 1))}`;
    previa.textContent = `${texto}, ${periodo}, no dia ${dados.cartao.diaVencimento}.`;
  }

  cValor.entrada.addEventListener('input', atualizar);
  cParcelas.entrada.addEventListener('change', atualizar);
  cPrimeira.entrada.addEventListener('change', () => {
    primeiraManual = true;
    atualizar();
  });
  cData.entrada.addEventListener('change', () => {
    if (!primeiraManual && dataValida(cData.entrada.value)) {
      cPrimeira.entrada.value = somarMeses(mesDe(cData.entrada.value), 1);
    }
    atualizar();
  });

  async function excluir() {
    const n = original.obj.parcelas;
    const pergunta = ehCompra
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
    const valor = lerValor(cValor.entrada.value);
    const data = cData.entrada.value;
    const categoriaId = cCategoria.entrada.value;
    const parcelas = Number(cParcelas.entrada.value);
    const primeiraParcela = cPrimeira.entrada.value;
    const cartao = noCartao();

    const erros = {};
    if (valor == null) erros.valor = 'Informe um valor maior que zero.';
    else if (cartao && valor < parcelas) erros.valor = 'Valor pequeno demais para esse número de parcelas.';
    if (!dataValida(data)) erros.data = 'Informe uma data válida.';
    if (!categoriaId) erros.categoria = 'Escolha uma categoria.';
    if (cartao && !mesValido(primeiraParcela)) erros.primeira = 'Informe o mês da 1ª parcela.';
    const campos = { valor: cValor, data: cData, categoria: cCategoria, primeira: cPrimeira };
    if (!semErros(campos, erros)) return;

    const id = original?.obj.id ?? gerarId();
    const descricao = cDescricao.entrada.value.trim();
    ctx.alterar((d) => {
      d.lancamentos = d.lancamentos.filter((x) => x.id !== id);
      d.comprasCartao = d.comprasCartao.filter((x) => x.id !== id);
      if (cartao) {
        d.comprasCartao.push({ id, valorTotal: valor, parcelas, primeiraParcela, dataCompra: data, categoriaId, descricao });
      } else {
        d.lancamentos.push({ id, tipo, valor, data, categoriaId, descricao });
      }
    });
    folha.fechar();
  }

  const formulario = h('form', { class: 'formulario', novalidate: true, onsubmit: salvar },
    segmentado('tipo', 'Tipo', [['gasto', 'Gasto'], ['entrada', 'Entrada']], tipo, (v) => {
      tipo = v;
      preencherCategorias(cCategoria.entrada, dados, tipo, cCategoria.entrada.value);
      atualizar();
    }),
    cValor.el, cData.el, cCategoria.el, cDescricao.el,
    grupoPagamento, grupoCartao,
    botoesAcao(original ? excluir : null));

  const titulo = !original ? 'Novo lançamento' : (ehCompra ? 'Compra no cartão' : 'Editar lançamento');
  const folha = abrirFolha(titulo, formulario);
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

  function salvar(evento) {
    evento.preventDefault();
    ctx.alterar((d) => {
      d.cartao.diaVencimento = Number(cDia.entrada.value);
    });
    folha.fechar();
  }

  const folha = abrirFolha('Cartão de crédito',
    h('form', { class: 'formulario', novalidate: true, onsubmit: salvar }, cDia.el, botoesAcao(null)));
}
