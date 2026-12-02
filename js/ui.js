// Helpers de interface: criação de elementos, folha inferior e diálogos.
// Texto do usuário sempre entra como nó de texto (nunca innerHTML).

const SVG_NS = 'http://www.w3.org/2000/svg';

function aplicar(el, attrs, ehSvg) {
  for (const [chave, valor] of Object.entries(attrs ?? {})) {
    if (valor == null || valor === false) continue;
    if (chave.startsWith('on') && typeof valor === 'function') {
      el.addEventListener(chave.slice(2), valor);
    } else if (chave === 'dataset') {
      Object.assign(el.dataset, valor);
    } else if (chave === 'value' && !ehSvg) {
      el.value = valor;
    } else {
      el.setAttribute(chave, valor === true ? '' : String(valor));
    }
  }
}

function anexar(el, filhos) {
  for (const filho of filhos.flat(Infinity)) {
    if (filho == null || filho === false) continue;
    el.append(filho instanceof Node ? filho : String(filho));
  }
}

/** Cria um elemento HTML. Eventos: { onclick: fn }. */
export function h(tag, attrs = {}, ...filhos) {
  const el = document.createElement(tag);
  aplicar(el, attrs, false);
  anexar(el, filhos);
  return el;
}

/** Cria um elemento SVG. */
export function s(tag, attrs = {}, ...filhos) {
  const el = document.createElementNS(SVG_NS, tag);
  aplicar(el, attrs, true);
  anexar(el, filhos);
  return el;
}

/** Abre a folha inferior (modal) com um título e conteúdo. */
export function abrirFolha(titulo, conteudo) {
  const dialog = document.getElementById('folha');
  const fechar = () => {
    if (dialog.open) dialog.close();
  };
  dialog.replaceChildren(
    h('header', { class: 'folha-topo' },
      h('h2', { id: 'titulo-folha' }, titulo),
      h('button', { type: 'button', class: 'botao-fechar', 'aria-label': 'Fechar', onclick: fechar }, '✕')),
    h('div', { class: 'folha-corpo' }, conteudo),
  );
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  return { fechar };
}

function dialogoCurto(conteudo, botoes, valorAoCancelar) {
  return new Promise((resolve) => {
    const dialog = document.getElementById('confirmacao');
    const responder = (valor) => {
      dialog.close();
      resolve(valor);
    };
    dialog.oncancel = () => resolve(valorAoCancelar);
    dialog.replaceChildren(
      ...conteudo,
      h('div', { class: 'acoes' }, botoes.map(([texto, classe, valor]) =>
        h('button', { type: 'button', class: `botao ${classe}`, onclick: () => responder(valor) }, texto))),
    );
    dialog.showModal();
  });
}

/** Pergunta de confirmação. Resolve true só se o usuário confirmar. */
export function confirmar(texto, textoBotao = 'Excluir', { perigo = true } = {}) {
  return dialogoCurto(
    [h('p', {}, texto)],
    [['Cancelar', 'secundario', false], [textoBotao, perigo ? 'perigo' : 'primario', true]],
    false,
  );
}

/** Mensagem informativa com um botão OK. */
export function mensagem(titulo, texto) {
  return dialogoCurto([h('h2', {}, titulo), h('p', {}, texto)], [['OK', 'primario', true]], true);
}
