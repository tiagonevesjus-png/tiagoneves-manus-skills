// A lista de arquivos guardados pelo service worker precisa cobrir toda a interface,
// senão o app abre sem internet com telas faltando.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLICO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public');
const sw = readFileSync(path.join(PUBLICO, 'sw.js'), 'utf8');
const lista = JSON.parse(
  sw
    .match(/const ARQUIVOS = (\[[\s\S]*?\]);/)[1]
    .replace(/'/g, '"')
    .replace(/,\s*\]/, ']'),
);

function arquivos(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? arquivos(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

test('todos os módulos JavaScript estão na lista do modo sem conexão', () => {
  const js = arquivos(path.join(PUBLICO, 'js')).map((f) => '/' + path.relative(PUBLICO, f).split(path.sep).join('/'));
  const faltando = js.filter((f) => !lista.includes(f));
  assert.deepEqual(faltando, []);
});

test('todo arquivo da lista existe e a página inicial é guardada como "/"', () => {
  assert.ok(lista.includes('/'));
  assert.ok(!lista.includes('/index.html'), '/index.html é redirecionado pelo servidor');
  for (const f of lista.filter((f) => f !== '/')) assert.ok(existsSync(path.join(PUBLICO, f)), `${f} não existe`);
});
