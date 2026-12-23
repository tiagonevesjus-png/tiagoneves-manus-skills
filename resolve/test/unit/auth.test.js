// Códigos de acesso e valores de sessão (login próprio do Resolve).
import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  gerarCodigo,
  formatarCodigo,
  normalizarCodigo,
  hashCodigo,
  hashSessao,
  gerarTokenSessao,
  tokenSessaoValido,
  TAMANHO_CODIGO,
} from '../../src/codigos.js';
import { nomeCookie } from '../../src/auth.js';

const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

it('gera códigos de 16 caracteres sem letras que se confundem', () => {
  const vistos = new Set();
  for (let i = 0; i < 2000; i++) {
    const c = gerarCodigo();
    assert.equal(c.length, TAMANHO_CODIGO);
    for (const ch of c) assert.ok(ALFABETO.includes(ch), `caractere inesperado: ${ch}`);
    assert.doesNotMatch(c, /[ILOU]/);
    vistos.add(c);
  }
  assert.equal(vistos.size, 2000, 'códigos repetidos');
});

it('usa todos os 32 símbolos com frequência parecida', () => {
  const contagem = new Map();
  const n = 4000;
  for (let i = 0; i < n; i++) for (const ch of gerarCodigo()) contagem.set(ch, (contagem.get(ch) || 0) + 1);
  assert.equal(contagem.size, 32);
  const esperado = (n * TAMANHO_CODIGO) / 32; // 2000 por símbolo
  for (const [ch, q] of contagem) assert.ok(Math.abs(q - esperado) < esperado * 0.15, `${ch}: ${q}`);
});

it('formata em quatro grupos e aceita o código digitado de várias formas', () => {
  const c = 'ABCD0123EFGH4567';
  const f = formatarCodigo(c);
  assert.equal(f, 'ABCD-0123-EFGH-4567');
  assert.equal(normalizarCodigo(f), c);
  assert.equal(normalizarCodigo(' abcd 0123 efgh 4567 '), c);
  assert.equal(normalizarCodigo('ABCD.O123_EFGH-4567'), c, 'O vira 0');
  assert.equal(normalizarCodigo('1111iiiiLLLLllll'), '1111111111111111', 'I e L viram 1');
});

it('recusa código incompleto, longo demais ou com caractere fora do alfabeto', () => {
  assert.equal(normalizarCodigo('ABCD-0123-EFGH-456'), null);
  assert.equal(normalizarCodigo('ABCD-0123-EFGH-45678'), null);
  assert.equal(normalizarCodigo('ABCD-0123-EFGH-456U'), null, 'U não faz parte do alfabeto');
  assert.equal(normalizarCodigo('ABCD-0123-EFGH-45!7'), null);
  assert.equal(normalizarCodigo('A'.repeat(65)), null);
  assert.equal(normalizarCodigo(undefined), null);
  assert.equal(normalizarCodigo(1234), null);
});

it('guarda só resumos: o mesmo código gera o mesmo resumo e código e sessão não se misturam', async () => {
  const c = gerarCodigo();
  const h1 = await hashCodigo(c);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.equal(await hashCodigo(c), h1);
  assert.notEqual(await hashCodigo(gerarCodigo()), h1);
  assert.notEqual(await hashSessao(c), h1, 'prefixos diferentes para código e sessão');
});

it('valor de sessão tem 256 bits em base64url e é conferido antes do uso', () => {
  const t = gerarTokenSessao();
  assert.equal(t.length, 43);
  assert.ok(tokenSessaoValido(t));
  assert.notEqual(gerarTokenSessao(), t);
  assert.equal(tokenSessaoValido(`${t}x`), false);
  assert.equal(tokenSessaoValido('abc'), false);
  assert.equal(tokenSessaoValido('a'.repeat(42) + '='), false);
  assert.equal(tokenSessaoValido(null), false);
});

it('cookie com prefixo __Host- em HTTPS e nome simples só em localhost sem HTTPS', () => {
  assert.equal(nomeCookie(new URL('https://resolve.exemplo.workers.dev/api/eu')), '__Host-resolve_sessao');
  assert.equal(nomeCookie(new URL('http://127.0.0.1:8787/api/eu')), 'resolve_sessao');
});
