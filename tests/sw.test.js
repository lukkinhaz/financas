import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));

function arquivosDoCache() {
  const sw = readFileSync(join(raiz, 'sw.js'), 'utf8');
  const bloco = sw.match(/const ARQUIVOS = \[([\s\S]*?)\];/);
  assert.ok(bloco, 'sw.js precisa ter "const ARQUIVOS = [...]"');
  return [...bloco[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function listar(pasta) {
  const caminho = join(raiz, pasta);
  if (!existsSync(caminho)) return [];
  return readdirSync(caminho).flatMap((nome) => {
    const completo = join(caminho, nome);
    if (statSync(completo).isDirectory()) return listar(relative(raiz, completo));
    return [`./${relative(raiz, completo).split(sep).join('/')}`];
  });
}

test('todo arquivo listado no cache existe', () => {
  for (const arquivo of arquivosDoCache()) {
    if (arquivo === './') continue;
    assert.ok(existsSync(join(raiz, arquivo)), `não existe: ${arquivo}`);
  }
});

test('todo arquivo do app está no cache (para funcionar sem internet)', () => {
  const lista = new Set(arquivosDoCache());
  const doApp = ['./', './index.html', './manifest.webmanifest', ...listar('js'), ...listar('css'), ...listar('icons')];
  for (const arquivo of doApp) assert.ok(lista.has(arquivo), `faltando no sw.js: ${arquivo}`);
});

test('a versão do cache acompanha a versão do app', () => {
  const sw = readFileSync(join(raiz, 'sw.js'), 'utf8');
  const app = readFileSync(join(raiz, 'js', 'app.js'), 'utf8');
  const versaoSw = sw.match(/const CACHE = 'financas-([\d.]+)'/)?.[1];
  const versaoApp = app.match(/const VERSAO_APP = '([\d.]+)'/)?.[1];
  assert.ok(versaoSw && versaoApp);
  assert.equal(versaoSw, versaoApp);
});
