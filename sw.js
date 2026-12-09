// Service worker: guarda os arquivos do app para funcionar sem internet.
// Ao mudar qualquer arquivo do app, aumente a versão aqui E em js/app.js (VERSAO_APP).

const CACHE = 'financas-1.5.2';

const ARQUIVOS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/backup.js',
  './js/banco.js',
  './js/calculos.js',
  './js/conexao.js',
  './js/dados.js',
  './js/datas.js',
  './js/formato.js',
  './js/projecao.js',
  './js/ui.js',
  './js/telas/ajustes.js',
  './js/telas/banco.js',
  './js/telas/cartao.js',
  './js/telas/comum.js',
  './js/telas/diario.js',
  './js/telas/formularios.js',
  './js/telas/icones.js',
  './js/telas/inicio.js',
  './js/telas/lancamentos.js',
  './js/telas/previsao.js',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (evento) => {
  // cache: 'reload' pula o cache do navegador (o GitHub Pages guarda por 10 min) e baixa a versão nova de verdade.
  evento.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(ARQUIVOS.map((url) => new Request(url, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (evento) => {
  if (evento.request.method !== 'GET') return;
  // Só os arquivos do próprio app passam pelo cache; o servidor do banco vai direto para a rede.
  if (new URL(evento.request.url).origin !== self.location.origin) return;
  evento.respondWith(
    caches.match(evento.request, { ignoreSearch: true })
      .then((resposta) => resposta || fetch(evento.request)),
  );
});
