// Inicialização: estado, abas, avisos gerais e salvamento.

import { carregar, salvar } from './dados.js';
import { hojeLocal, mesDe } from './datas.js';
import { formatarMesLongo } from './formato.js';
import { telaInicio } from './telas/inicio.js';
import { telaLancamentos } from './telas/lancamentos.js';
import { telaPrevisao } from './telas/previsao.js';
import { telaAjustes } from './telas/ajustes.js';
import { telaCartao } from './telas/cartao.js';
import { abrirFormLancamento } from './telas/formularios.js';
import { faixa, botaoLink, capitalizar } from './telas/comum.js';

const VERSAO_APP = '1.4.1';

const TELAS = {
  inicio: {
    titulo: 'Olá! 👋',
    subtitulo: (ctx) => capitalizar(formatarMesLongo(mesDe(ctx.hoje))),
    render: telaInicio,
  },
  lancamentos: { titulo: 'Lançamentos', render: telaLancamentos },
  cartao: { titulo: 'Cartão', render: telaCartao },
  previsao: { titulo: 'Previsão', render: telaPrevisao },
  ajustes: { titulo: 'Ajustes', render: telaAjustes },
};

let storage = null;
try {
  storage = window.localStorage;
} catch {
  storage = null;
}

const inicial = carregar(storage);
const estado = {
  dados: inicial.dados,
  aba: 'inicio',
  voltarPara: 'inicio',
  animar: true,
  avisoCarregar: inicial.aviso,
  erroSalvar: false,
};

const ctx = {
  get dados() {
    return estado.dados;
  },
  get hoje() {
    return hojeLocal();
  },
  instalado: navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches,
  versao: VERSAO_APP,
  ui: { mesLancamentos: null, mesDiario: null, mesFatura: null, mesPrevisao: null },
  /** Aplica a mudança, salva e redesenha. Devolve true se salvou. */
  alterar(mudanca) {
    mudanca(estado.dados);
    const ok = salvar(storage, estado.dados);
    estado.erroSalvar = !ok;
    redesenhar();
    return ok;
  },
  substituirDados(novos) {
    estado.dados = novos;
    return ctx.alterar(() => {});
  },
  redesenhar,
  irPara(aba) {
    if (aba === 'ajustes' && estado.aba !== 'ajustes') estado.voltarPara = estado.aba;
    estado.animar = estado.aba !== aba;
    estado.aba = aba;
    redesenhar();
    window.scrollTo(0, 0);
  },
};

function avisosGerais() {
  const lista = [];
  if (estado.erroSalvar) {
    lista.push(faixa('erro', 'Não foi possível salvar. Exporte um backup agora.',
      botaoLink('Ir para o backup', () => ctx.irPara('ajustes'))));
  }
  if (estado.avisoCarregar === 'corrompido') {
    lista.push(faixa('erro',
      'Os dados salvos estavam danificados. Uma cópia foi guardada e o app começou vazio. '
      + 'Se você tiver um backup, importe em Ajustes.',
      botaoLink('Entendi', () => {
        estado.avisoCarregar = null;
        redesenhar();
      })));
  }
  if (estado.avisoCarregar === 'indisponivel') {
    lista.push(faixa('erro',
      'Este navegador não está deixando o app guardar dados (modo privado?). Nada do que for lançado será salvo.'));
  }
  return lista;
}

function redesenhar() {
  const tela = TELAS[estado.aba];
  const titulo = typeof tela.titulo === 'function' ? tela.titulo(ctx) : tela.titulo;
  document.getElementById('titulo').textContent = titulo;
  document.getElementById('subtitulo').textContent = tela.subtitulo?.(ctx) ?? '';
  document.getElementById('botao-voltar').hidden = estado.aba !== 'ajustes';
  document.getElementById('botao-ajustes').hidden = estado.aba === 'ajustes';
  document.getElementById('avisos').replaceChildren(...avisosGerais());
  const conteudo = document.getElementById('conteudo');
  conteudo.replaceChildren(tela.render(ctx));
  // Animação de entrada só ao trocar de aba (não a cada alteração salva).
  conteudo.classList.remove('entrando');
  if (estado.animar) {
    void conteudo.offsetWidth;
    conteudo.classList.add('entrando');
    estado.animar = false;
  }
  for (const botao of document.querySelectorAll('.abas button[data-aba]')) {
    const ativa = botao.dataset.aba === estado.aba;
    botao.classList.toggle('ativa', ativa);
    if (ativa) botao.setAttribute('aria-current', 'page');
    else botao.removeAttribute('aria-current');
  }
}

for (const botao of document.querySelectorAll('.abas button[data-aba]')) {
  botao.addEventListener('click', () => ctx.irPara(botao.dataset.aba));
}
document.getElementById('botao-novo').addEventListener('click', () => abrirFormLancamento(ctx));
document.getElementById('botao-ajustes').addEventListener('click', () => ctx.irPara('ajustes'));
document.getElementById('botao-voltar').addEventListener('click', () => ctx.irPara(estado.voltarPara));

// Tocar fora da folha fecha a folha.
const folha = document.getElementById('folha');
folha.addEventListener('click', (evento) => {
  if (evento.target === folha) folha.close();
});

// Guarda os arquivos do app para funcionar sem internet, e procura versão nova.
let registro = null;
function procurarAtualizacao() {
  registro?.update().catch(() => {});
}

// Ao voltar para o app (pode ter virado o dia), atualiza a tela e procura versão nova.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  redesenhar();
  procurarAtualizacao();
});

// Pede ao navegador para não apagar os dados por falta de espaço.
navigator.storage?.persist?.().catch(() => {});

if ('serviceWorker' in navigator) {
  // Quando a versão nova assume, recarrega a página para mostrá-la. Se houver uma folha aberta
  // (formulário no meio), espera ela fechar para não perder o que está sendo digitado.
  const jaTinhaVersao = Boolean(navigator.serviceWorker.controller);
  let recarregou = false;
  const recarregar = () => {
    if (recarregou) return;
    recarregou = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!jaTinhaVersao) return;
    if (folha.open) folha.addEventListener('close', recarregar, { once: true });
    else recarregar();
  });
  // updateViaCache 'none': ao procurar versão nova, sempre pergunta ao site (sem cache do navegador).
  // Registra depois que a página terminou de carregar (no meio do carregamento o registro pode ser abortado).
  const registrar = () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then((r) => {
        registro = r;
        procurarAtualizacao();
      })
      .catch(() => {});
  };
  if (document.readyState === 'complete') registrar();
  else window.addEventListener('load', registrar, { once: true });
}

redesenhar();
