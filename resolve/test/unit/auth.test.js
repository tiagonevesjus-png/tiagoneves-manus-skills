// Verificação do JWT do Cloudflare Access com chaves geradas no próprio teste.
import { it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { identificar, verificarJwtAccess, _limparCacheChaves } from '../../src/auth.js';

const DOMINIO = 'equipe-teste.cloudflareaccess.com';
const AUD = 'aud-teste-123';
const env = { ACCESS_TEAM_DOMAIN: DOMINIO, ACCESS_AUD: AUD, ALLOWED_EMAILS: 'ana@exemplo.com, bia@exemplo.com' };

const par = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
);
const jwkPublica = { ...(await crypto.subtle.exportKey('jwk', par.publicKey)), kid: 'k1' };
const outroPar = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
);

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');

async function token(payload, { chave = par.privateKey, kid = 'k1' } = {}) {
  const h = b64url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })));
  const p = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chave, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(new Uint8Array(sig))}`;
}

let buscas = 0;
const fetchFn = async (url) => {
  buscas += 1;
  assert.equal(url, `https://${DOMINIO}/cdn-cgi/access/certs`);
  return new Response(JSON.stringify({ keys: [jwkPublica] }), { status: 200 });
};

const agora = () => Math.floor(Date.now() / 1000);
const valido = () => ({ aud: [AUD], email: 'Ana@Exemplo.com', iss: `https://${DOMINIO}`, exp: agora() + 600, iat: agora() });

function requisicao(jwt, host = 'resolve.exemplo.workers.dev') {
  return new Request(`https://${host}/api/eu`, { headers: jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {} });
}

beforeEach(() => {
  _limparCacheChaves();
  buscas = 0;
});

it('aceita token válido e normaliza o e-mail', async () => {
  const r = await identificar(requisicao(await token(valido())), env, { fetchFn });
  assert.deepEqual(r, { email: 'ana@exemplo.com', modo: 'access' });
});

it('reaproveita as chaves em cache', async () => {
  await identificar(requisicao(await token(valido())), env, { fetchFn });
  await identificar(requisicao(await token(valido())), env, { fetchFn });
  assert.equal(buscas, 1);
});

it('recusa assinatura de outra chave', async () => {
  const t = await token(valido(), { chave: outroPar.privateKey });
  await assert.rejects(() => identificar(requisicao(t), env, { fetchFn }), { status: 401 });
});

it('recusa audiência, emissor ou validade errados', async () => {
  await assert.rejects(() => verificarJwtAccess(token({ ...valido(), aud: ['outra'] }).then((x) => x), env, fetchFn), { status: 401 });
  for (const ruim of [{ aud: ['outra'] }, { iss: 'https://outra.cloudflareaccess.com' }, { exp: agora() - 3600 }, { nbf: agora() + 3600 }]) {
    const t = await token({ ...valido(), ...ruim });
    await assert.rejects(() => identificar(requisicao(t), env, { fetchFn }), { status: 401 }, JSON.stringify(ruim));
  }
});

it('recusa token adulterado e algoritmo diferente de RS256', async () => {
  const t = await token(valido());
  const [h, , s] = t.split('.');
  const p2 = b64url(new TextEncoder().encode(JSON.stringify({ ...valido(), email: 'intruso@exemplo.com' })));
  await assert.rejects(() => identificar(requisicao(`${h}.${p2}.${s}`), env, { fetchFn }), { status: 401 });
  const hNone = b64url(new TextEncoder().encode(JSON.stringify({ alg: 'none', kid: 'k1' })));
  await assert.rejects(() => identificar(requisicao(`${hNone}.${p2}.`), env, { fetchFn }), { status: 401 });
});

it('e-mail fora da lista do piloto recebe 403', async () => {
  const t = await token({ ...valido(), email: 'carla@exemplo.com' });
  await assert.rejects(() => identificar(requisicao(t), env, { fetchFn }), { status: 403 });
});

it('sem token: 401; sem configuração: 500 (falha fechada)', async () => {
  await assert.rejects(() => identificar(requisicao(null), env, { fetchFn }), { status: 401 });
  await assert.rejects(() => identificar(requisicao(null), {}, { fetchFn }), { status: 500 });
});

it('modo de desenvolvimento só vale em localhost e sem Access configurado', async () => {
  const dev = { DEV_AUTH: '1' };
  const local = new Request('http://localhost:8787/api/eu', { headers: { 'X-Dev-Email': 'teste@local.dev' } });
  assert.equal((await identificar(local, dev)).modo, 'dev');
  const remoto = new Request('https://resolve.exemplo.workers.dev/api/eu', { headers: { 'X-Dev-Email': 'teste@local.dev' } });
  await assert.rejects(() => identificar(remoto, dev), { status: 500 });
  const comAccess = new Request('http://localhost:8787/api/eu', { headers: { 'X-Dev-Email': 'teste@local.dev' } });
  await assert.rejects(() => identificar(comAccess, { ...dev, ...env }, { fetchFn }), { status: 401 });
});
