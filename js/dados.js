// Dados do app: padrões, validação, carregar/salvar e backup.
// Funções puras: o armazenamento (localStorage ou um falso nos testes) é recebido por parâmetro.

import { dataValida, mesValido } from './datas.js';

export const CHAVE = 'financas.v1';
export const VERSAO = 1;
export const MAX_PARCELAS = 60;
const FORMAS = ['cartao', 'outro'];
const MODOS_ESTIMATIVA = ['auto', 'fixo', 'nenhum'];
const SETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_IDS_BANCO = 3000;

const CATEGORIAS_PADRAO = [
  ['mercado', 'Mercado', 'gasto'],
  ['moradia', 'Moradia', 'gasto'],
  ['contas-casa', 'Contas da casa', 'gasto'],
  ['transporte', 'Transporte', 'gasto'],
  ['alimentacao-fora', 'Alimentação fora', 'gasto'],
  ['saude', 'Saúde', 'gasto'],
  ['lazer', 'Lazer', 'gasto'],
  ['compras', 'Compras', 'gasto'],
  ['outros-gasto', 'Outros', 'gasto'],
  ['salario', 'Salário', 'entrada'],
  ['extra', 'Extra', 'entrada'],
  ['outros-entrada', 'Outros', 'entrada'],
];

export function dadosPadrao() {
  return {
    versao: VERSAO,
    saldoInicial: null,
    cartao: { diaVencimento: 10, limite: null },
    categorias: CATEGORIAS_PADRAO.map(([id, nome, tipo]) => ({ id, nome, tipo, limite: null })),
    lancamentos: [],
    comprasCartao: [],
    fixas: [],
    estimativa: { modo: 'auto', valor: null },
    banco: { importados: [], compras: [], diferentes: [], ultimaBusca: null, cartoes: [], cartoesEm: null, contas: [], contasEm: null },
    ultimoBackup: null,
  };
}

export function gerarId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// ---------- validação ----------

class ErroValidacao extends Error {}
const falha = (mensagem) => { throw new ErroValidacao(mensagem); };

const ehObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const inteiroPositivo = (x) => Number.isSafeInteger(x) && x > 0;
const inteiroEntre = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const textoNaoVazio = (x) => typeof x === 'string' && x.trim() !== '';
const TIPOS = ['gasto', 'entrada'];

/** Marcas "veio do banco", "confirmado pelo banco" e "ainda pendente no banco" (só guardadas quando verdadeiras). */
const importado = (x) => ({
  ...(x.importado === true ? { importado: true } : {}),
  ...(x.confirmado === true ? { confirmado: true } : {}),
  ...(x.pendente === true ? { pendente: true } : {}),
});

function texto(x, onde) {
  if (x == null) return '';
  if (typeof x !== 'string') falha(`${onde}: descrição inválida.`);
  return x;
}

function normalizar(obj) {
  if (!ehObjeto(obj)) falha('Arquivo em formato desconhecido.');
  if (obj.versao !== VERSAO) falha(`Esta versão de dados não é suportada (${obj.versao}).`);

  let saldoInicial = null;
  if (obj.saldoInicial != null) {
    const s = obj.saldoInicial;
    if (!ehObjeto(s) || !Number.isSafeInteger(s.valor) || !dataValida(s.data)) falha('Saldo inicial inválido.');
    saldoInicial = { valor: s.valor, data: s.data };
  }

  if (!ehObjeto(obj.cartao) || !inteiroEntre(obj.cartao.diaVencimento, 1, 31)) {
    falha('Dia de vencimento do cartão inválido.');
  }
  // Campos da versão 1.2 (opcionais: dados e backups antigos não têm).
  if (obj.cartao.limite != null && !inteiroPositivo(obj.cartao.limite)) falha('Limite do cartão inválido.');
  let estimativa = { modo: 'auto', valor: null };
  if (obj.estimativa != null) {
    const e = obj.estimativa;
    if (!ehObjeto(e) || !MODOS_ESTIMATIVA.includes(e.modo)) falha('Estimativa do dia a dia inválida.');
    if (e.modo === 'fixo' && !inteiroPositivo(e.valor)) falha('Valor da estimativa do dia a dia inválido.');
    estimativa = { modo: e.modo, valor: e.modo === 'fixo' ? e.valor : null };
  }

  const lista = (nome, rotulo) => {
    if (!Array.isArray(obj[nome])) falha(`Lista de ${rotulo} ausente.`);
    return obj[nome];
  };

  const tipoDaCategoria = new Map();
  const categorias = lista('categorias', 'categorias').map((c, i) => {
    const onde = `Categoria ${i + 1}`;
    if (!ehObjeto(c) || !textoNaoVazio(c.id) || !textoNaoVazio(c.nome) || !TIPOS.includes(c.tipo)) {
      falha(`${onde}: dados inválidos.`);
    }
    if (tipoDaCategoria.has(c.id)) falha(`${onde}: identificador repetido.`);
    if (c.limite != null && (c.tipo !== 'gasto' || !inteiroPositivo(c.limite))) falha(`${onde}: limite inválido.`);
    tipoDaCategoria.set(c.id, c.tipo);
    return { id: c.id, nome: c.nome, tipo: c.tipo, limite: c.limite ?? null };
  });
  const categoriaOk = (id, tipo) => tipoDaCategoria.get(id) === tipo;

  const lancamentos = lista('lancamentos', 'lançamentos').map((l, i) => {
    const onde = `Lançamento ${i + 1}`;
    if (!ehObjeto(l) || !textoNaoVazio(l.id)) falha(`${onde}: dados inválidos.`);
    if (!TIPOS.includes(l.tipo)) falha(`${onde}: tipo inválido.`);
    if (!inteiroPositivo(l.valor)) falha(`${onde}: valor inválido.`);
    if (!dataValida(l.data)) falha(`${onde}: data inválida.`);
    if (!categoriaOk(l.categoriaId, l.tipo)) falha(`${onde}: categoria inválida.`);
    return {
      id: l.id, tipo: l.tipo, valor: l.valor, data: l.data,
      categoriaId: l.categoriaId, descricao: texto(l.descricao, onde), ...importado(l),
    };
  });

  const comprasCartao = lista('comprasCartao', 'compras parceladas').map((c, i) => {
    const onde = `Compra parcelada ${i + 1}`;
    if (!ehObjeto(c) || !textoNaoVazio(c.id)) falha(`${onde}: dados inválidos.`);
    const forma = c.forma ?? 'cartao';
    if (!FORMAS.includes(forma)) falha(`${onde}: forma de pagamento inválida.`);
    if (forma === 'outro' && !inteiroEntre(c.dia, 1, 31)) falha(`${onde}: dia de vencimento inválido.`);
    if (!inteiroEntre(c.parcelas, 1, MAX_PARCELAS)) falha(`${onde}: número de parcelas inválido.`);
    if (!inteiroPositivo(c.valorTotal) || c.valorTotal < c.parcelas) falha(`${onde}: valor inválido.`);
    if (!mesValido(c.primeiraParcela)) falha(`${onde}: mês da 1ª parcela inválido.`);
    if (!dataValida(c.dataCompra)) falha(`${onde}: data da compra inválida.`);
    if (!categoriaOk(c.categoriaId, 'gasto')) falha(`${onde}: categoria inválida.`);
    // Parcelas fora do cartão que o banco mostrou pagas: { mes, data, valor }.
    const pagamentos = c.pagamentos ?? [];
    if (!Array.isArray(pagamentos) || pagamentos.length > MAX_PARCELAS
      || !pagamentos.every((p) => ehObjeto(p) && mesValido(p.mes) && dataValida(p.data) && inteiroPositivo(p.valor))) {
      falha(`${onde}: pagamentos inválidos.`);
    }
    return {
      id: c.id, valorTotal: c.valorTotal, parcelas: c.parcelas, primeiraParcela: c.primeiraParcela,
      dataCompra: c.dataCompra, categoriaId: c.categoriaId, descricao: texto(c.descricao, onde),
      forma, dia: forma === 'outro' ? c.dia : null, ...importado(c),
      ...(forma === 'outro' && pagamentos.length ? { pagamentos: pagamentos.map((p) => ({ mes: p.mes, data: p.data, valor: p.valor })) } : {}),
    };
  });

  const fixas = lista('fixas', 'contas fixas').map((f, i) => {
    const onde = `Conta fixa ${i + 1}`;
    if (!ehObjeto(f) || !textoNaoVazio(f.id)) falha(`${onde}: dados inválidos.`);
    if (!TIPOS.includes(f.tipo)) falha(`${onde}: tipo inválido.`);
    if (!textoNaoVazio(f.descricao)) falha(`${onde}: descrição obrigatória.`);
    if (!inteiroPositivo(f.valor)) falha(`${onde}: valor inválido.`);
    if (!categoriaOk(f.categoriaId, f.tipo)) falha(`${onde}: categoria inválida.`);
    if (!inteiroEntre(f.dia, 1, 31)) falha(`${onde}: dia inválido.`);
    if (!mesValido(f.inicio)) falha(`${onde}: mês de início inválido.`);
    if (f.fim != null && (!mesValido(f.fim) || f.fim < f.inicio)) falha(`${onde}: mês de fim inválido.`);
    return {
      id: f.id, tipo: f.tipo, descricao: f.descricao, valor: f.valor, categoriaId: f.categoriaId,
      dia: f.dia, inicio: f.inicio, fim: f.fim ?? null,
    };
  });

  // Importação do banco (versão 1.3, opcional): ids já vistos, para não importar duas vezes.
  let banco = { importados: [], compras: [], diferentes: [], ultimaBusca: null, cartoes: [], cartoesEm: null, contas: [], contasEm: null };
  if (obj.banco != null) {
    const b = obj.banco;
    const ids = (x) => Array.isArray(x) && x.length <= MAX_IDS_BANCO
      && x.every((i) => typeof i === 'string' && i.length > 0 && i.length <= 120);
    if (!ehObjeto(b) || !ids(b.importados) || !ids(b.compras) || (b.diferentes != null && !ids(b.diferentes))) {
      falha('Dados da importação do banco inválidos.');
    }
    if (b.ultimaBusca != null && (typeof b.ultimaBusca !== 'string' || Number.isNaN(Date.parse(b.ultimaBusca)))) {
      falha('Data da última busca no banco inválida.');
    }
    const centavos = (x) => x == null || Number.isSafeInteger(x);
    const cartaoOk = (c) => ehObjeto(c) && typeof c.nome === 'string' && c.nome.length <= 60
      && centavos(c.limite) && centavos(c.disponivel) && centavos(c.fatura)
      && (c.vencimento == null || dataValida(c.vencimento))
      && (c.faturas == null || (Array.isArray(c.faturas) && c.faturas.length <= 6
        && c.faturas.every((f) => ehObjeto(f) && mesValido(f.mes) && Number.isSafeInteger(f.total)
          && (f.pagaEm == null || dataValida(f.pagaEm)))));
    if (b.cartoes != null && (!Array.isArray(b.cartoes) || b.cartoes.length > 5 || !b.cartoes.every(cartaoOk))) {
      falha('Limite do cartão vindo do banco inválido.');
    }
    if (b.cartoesEm != null && (typeof b.cartoesEm !== 'string' || Number.isNaN(Date.parse(b.cartoesEm)))) {
      falha('Data do limite do cartão inválida.');
    }
    const contaOk = (c) => ehObjeto(c) && typeof c.nome === 'string' && c.nome.length <= 60 && Number.isSafeInteger(c.saldo);
    if (b.contas != null && (!Array.isArray(b.contas) || b.contas.length > 5 || !b.contas.every(contaOk))) {
      falha('Saldo da conta vindo do banco inválido.');
    }
    if (b.contasEm != null && (typeof b.contasEm !== 'string' || Number.isNaN(Date.parse(b.contasEm)))) {
      falha('Data do saldo da conta inválida.');
    }
    banco = {
      importados: [...b.importados], compras: [...b.compras], diferentes: [...(b.diferentes ?? [])],
      ultimaBusca: b.ultimaBusca ?? null,
      cartoes: (b.cartoes ?? []).map((c) => ({
        nome: c.nome, limite: c.limite ?? null, disponivel: c.disponivel ?? null, fatura: c.fatura ?? null,
        vencimento: c.vencimento ?? null, faturas: (c.faturas ?? []).map((f) => ({ mes: f.mes, total: f.total, ...(f.pagaEm ? { pagaEm: f.pagaEm } : {}) })),
      })),
      cartoesEm: b.cartoesEm ?? null,
      contas: (b.contas ?? []).map((c) => ({ nome: c.nome, saldo: c.saldo })),
      contasEm: b.contasEm ?? null,
    };
  }

  let ultimoBackup = null;
  if (obj.ultimoBackup != null) {
    if (typeof obj.ultimoBackup !== 'string' || Number.isNaN(Date.parse(obj.ultimoBackup))) {
      falha('Data do último backup inválida.');
    }
    ultimoBackup = obj.ultimoBackup;
  }

  return {
    versao: VERSAO, saldoInicial,
    cartao: { diaVencimento: obj.cartao.diaVencimento, limite: obj.cartao.limite ?? null },
    categorias, lancamentos, comprasCartao, fixas, estimativa, banco, ultimoBackup,
  };
}

/** Confere estrutura e tipos. Devolve uma cópia só com os campos conhecidos. */
export function validarDados(obj) {
  try {
    return { ok: true, dados: normalizar(obj) };
  } catch (e) {
    if (e instanceof ErroValidacao) return { ok: false, erro: e.message };
    throw e;
  }
}

// ---------- armazenamento ----------

export function carregar(storage) {
  let bruto;
  try {
    bruto = storage.getItem(CHAVE);
  } catch {
    return { dados: dadosPadrao(), aviso: 'indisponivel' };
  }
  if (bruto == null) return { dados: dadosPadrao(), aviso: null };

  let r;
  try {
    r = validarDados(JSON.parse(bruto));
  } catch {
    r = { ok: false };
  }
  if (r.ok) return { dados: r.dados, aviso: null };

  try {
    storage.setItem(`${CHAVE}.corrompido.${Date.now()}`, bruto);
  } catch {
    // sem espaço para a cópia: o original continua na chave principal até o próximo salvamento
  }
  return { dados: dadosPadrao(), aviso: 'corrompido' };
}

export function salvar(storage, dados) {
  try {
    storage.setItem(CHAVE, JSON.stringify(dados));
    return true;
  } catch {
    return false;
  }
}

// ---------- backup ----------

export function nomeArquivoBackup(hoje) {
  return `financas-backup-${hoje}.json`;
}

export function textoBackup(dados, agoraIso) {
  return JSON.stringify({ ...dados, exportadoEm: agoraIso }, null, 2);
}

export function lerBackup(texto) {
  let obj;
  try {
    obj = JSON.parse(texto);
  } catch {
    return { ok: false, erro: 'O arquivo não é um backup válido (conteúdo ilegível).' };
  }
  if (obj && typeof obj === 'object') {
    obj = { ...obj };
    delete obj.exportadoEm;
  }
  const r = validarDados(obj);
  if (!r.ok) return { ok: false, erro: r.erro };
  const d = r.dados;
  return {
    ok: true,
    dados: d,
    resumo: {
      lancamentos: d.lancamentos.length,
      comprasCartao: d.comprasCartao.length,
      fixas: d.fixas.length,
      categorias: d.categorias.length,
    },
  };
}

export function precisaBackup(dados, agora = new Date()) {
  const temDados = dados.saldoInicial != null || dados.lancamentos.length > 0
    || dados.comprasCartao.length > 0 || dados.fixas.length > 0;
  if (!temDados) return false;
  if (!dados.ultimoBackup) return true;
  return agora.getTime() - Date.parse(dados.ultimoBackup) > SETE_DIAS_MS;
}

/** Quantos lançamentos, compras e contas fixas usam a categoria. */
export function categoriaEmUso(dados, id) {
  return [dados.lancamentos, dados.comprasCartao, dados.fixas]
    .reduce((total, lista) => total + lista.filter((x) => x.categoriaId === id).length, 0);
}
