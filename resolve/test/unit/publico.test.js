// Arquivos da interface embutidos no Worker (modo de publicação): entrega e gerador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { servirEmbutido } from '../../src/publico.js';
import { gerarArquivosEmbutidos } from '../../scripts/producao.mjs';

const PUBLICO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const BASE = 'https://resolve.exemplo.workers.dev';
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x00, 0xff];
const ARQ = {
  '/index.html': { tipo: 'text/html; charset=utf-8', etag: '"i1"', texto: '<!doctype html><title>Resolve</title>' },
  '/js/app.js': { tipo: 'text/javascript; charset=utf-8', etag: '"a1"', texto: 'console.log("ação")' },
  '/icone.png': { tipo: 'image/png', etag: '"p1"', base64: Buffer.from(PNG).toString('base64') },
};
const pedir = (caminho, init) => servirEmbutido(new Request(BASE + caminho, init), ARQ);

test('"/" entrega a página inicial e /index.html redireciona para "/"', async () => {
  const r = pedir('/');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.match(await r.text(), /Resolve/);
  const redirecionada = pedir('/index.html?x=1');
  assert.equal(redirecionada.status, 307);
  assert.equal(redirecionada.headers.get('Location'), '/?x=1');
});

test('texto com acento sai em UTF-8 e arquivo binário sai com os bytes originais', async () => {
  assert.equal(await pedir('/js/app.js').text(), 'console.log("ação")');
  const bytes = new Uint8Array(await pedir('/icone.png').arrayBuffer());
  assert.deepEqual([...bytes], PNG);
  assert.deepEqual([...new Uint8Array(await pedir('/icone.png').arrayBuffer())], PNG, 'segunda entrega igual');
});

test('If-None-Match com o ETag atual devolve 304 sem corpo', async () => {
  const r = pedir('/js/app.js', { headers: { 'If-None-Match': 'W/"x", "a1"' } });
  assert.equal(r.status, 304);
  assert.equal(await r.text(), '');
  assert.equal(pedir('/js/app.js', { headers: { 'If-None-Match': '"outro"' } }).status, 200);
});

test('caminho desconhecido: navegação recebe a página inicial e o resto recebe 404', async () => {
  const nav = pedir('/qualquer/coisa', { headers: { Accept: 'text/html,application/xhtml+xml' } });
  assert.equal(nav.status, 200);
  assert.match(await nav.text(), /Resolve/);
  assert.equal(pedir('/nao-existe.png', { headers: { Accept: 'image/*' } }).status, 404);
});

test('HEAD sai sem corpo e os demais métodos são recusados', async () => {
  const h = pedir('/js/app.js', { method: 'HEAD' });
  assert.equal(h.status, 200);
  assert.equal(await h.text(), '');
  const p = pedir('/js/app.js', { method: 'POST', body: 'x' });
  assert.equal(p.status, 405);
  assert.equal(p.headers.get('Allow'), 'GET, HEAD');
});

test('o gerador embute todos os arquivos de public/ com tipo e conteúdo fiéis', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'resolve-embutido-'));
  try {
    const destino = path.join(dir, 'publico.mjs');
    const quantidade = gerarArquivosEmbutidos(destino);
    const { ARQUIVOS } = await import(pathToFileURL(destino).href);
    const noDisco = readdirSync(PUBLICO, { recursive: true })
      .filter((rel) => statSync(path.join(PUBLICO, rel)).isFile())
      .map((rel) => `/${rel.split(path.sep).join('/')}`)
      .sort();
    assert.equal(quantidade, noDisco.length);
    assert.deepEqual(Object.keys(ARQUIVOS).sort(), noDisco);
    assert.equal(ARQUIVOS['/index.html'].tipo, 'text/html; charset=utf-8');
    assert.equal(ARQUIVOS['/manifest.webmanifest'].tipo, 'application/manifest+json');
    assert.equal(ARQUIVOS['/sw.js'].texto, readFileSync(path.join(PUBLICO, 'sw.js'), 'utf8'));
    const icone = readFileSync(path.join(PUBLICO, 'icons', 'icon-512.png'));
    assert.deepEqual(Buffer.from(ARQUIVOS['/icons/icon-512.png'].base64, 'base64'), icone);
    const r = servirEmbutido(new Request(`${BASE}/icons/icon-512.png`), ARQUIVOS);
    assert.equal(r.headers.get('Content-Type'), 'image/png');
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), icone);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
