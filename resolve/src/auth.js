// Identificação do participante.
//
// Produção: Cloudflare Access (Zero Trust) faz o login (código por e-mail) e entrega
// ao Worker um JWT assinado. Aqui conferimos assinatura, audiência, emissor e validade,
// e depois a lista de e-mails autorizados do piloto (ALLOWED_EMAILS).
//
// Desenvolvimento: com DEV_AUTH=1 e acesso por localhost, o e-mail vem do cabeçalho
// X-Dev-Email ou do cookie dev_email. Esse modo nunca funciona fora de localhost nem
// quando ACCESS_AUD está configurado.
//
// Para usar o login de outra plataforma (por exemplo, a que hospeda o endereço atual),
// troca-se só esta função por outra que devolva { email } a partir da sessão dela.

import { HttpError, lerCookie } from './http.js';

const CACHE_CHAVES_MS = 10 * 60 * 1000;
let cacheChaves = { dominio: '', expira: 0, chaves: new Map() };

export function modoDevPermitido(request, env) {
  const host = new URL(request.url).hostname;
  return env.DEV_AUTH === '1' && !env.ACCESS_AUD && (host === 'localhost' || host === '127.0.0.1');
}

function listaPermitidos(env) {
  return String(env.ALLOWED_EMAILS || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function identificar(request, env, opcoes = {}) {
  const fetchFn = opcoes.fetchFn || fetch;
  let email;
  let modo;

  if (modoDevPermitido(request, env)) {
    modo = 'dev';
    email = request.headers.get('X-Dev-Email') || lerCookie(request, 'dev_email');
    if (!email) throw new HttpError(401, 'Modo de desenvolvimento: entre com um e-mail de teste.', 'login_dev');
  } else if (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
    modo = 'access';
    // A documentação do Access recomenda validar o cabeçalho, não o cookie CF_Authorization.
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token) throw new HttpError(401, 'Sessão não encontrada. Entre novamente.', 'sessao');
    const payload = await verificarJwtAccess(token, env, fetchFn);
    email = payload.email;
  } else {
    throw new HttpError(500, 'Autenticação não configurada no servidor (ACCESS_TEAM_DOMAIN e ACCESS_AUD).', 'auth_config');
  }

  email = String(email || '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) throw new HttpError(401, 'Sessão inválida. Entre novamente.', 'sessao');

  const permitidos = listaPermitidos(env);
  const liberado =
    modo === 'dev'
      ? permitidos.length === 0 || permitidos.includes('*') || permitidos.includes(email)
      : permitidos.includes(email);
  if (!liberado) {
    throw new HttpError(403, 'Esta conta não está autorizada no piloto do Resolve. Peça o convite ao responsável.', 'nao_autorizado');
  }
  return { email, modo };
}

function erroSessao() {
  return new HttpError(401, 'Sessão expirada ou inválida. Entre novamente.', 'sessao');
}

function normalizarDominio(valor) {
  return String(valor || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
}

function base64UrlParaBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function base64UrlParaTexto(s) {
  return new TextDecoder().decode(base64UrlParaBytes(s));
}

async function obterChave(dominio, kid, fetchFn, forcar = false) {
  const agora = Date.now();
  if (forcar || cacheChaves.dominio !== dominio || cacheChaves.expira < agora) {
    const resp = await fetchFn(`https://${dominio}/cdn-cgi/access/certs`);
    if (!resp.ok) throw new HttpError(503, 'Não foi possível validar a sessão agora. Tente de novo.', 'auth_indisponivel');
    const jwks = await resp.json();
    const chaves = new Map();
    for (const jwk of jwks.keys || []) {
      if (jwk.kty !== 'RSA' || !jwk.kid) continue;
      const chave = await crypto.subtle.importKey(
        'jwk',
        { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      chaves.set(jwk.kid, chave);
    }
    cacheChaves = { dominio, expira: agora + CACHE_CHAVES_MS, chaves };
  }
  return cacheChaves.chaves.get(kid) || null;
}

export async function verificarJwtAccess(token, env, fetchFn = fetch) {
  const partes = String(token).split('.');
  if (partes.length !== 3) throw erroSessao();
  const [h64, p64, s64] = partes;
  let cabecalho;
  let payload;
  try {
    cabecalho = JSON.parse(base64UrlParaTexto(h64));
    payload = JSON.parse(base64UrlParaTexto(p64));
  } catch {
    throw erroSessao();
  }
  if (cabecalho.alg !== 'RS256' || !cabecalho.kid) throw erroSessao();

  const dominio = normalizarDominio(env.ACCESS_TEAM_DOMAIN);
  let chave = await obterChave(dominio, cabecalho.kid, fetchFn);
  if (!chave) chave = await obterChave(dominio, cabecalho.kid, fetchFn, true); // rotação de chave
  if (!chave) throw erroSessao();

  const valida = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    chave,
    base64UrlParaBytes(s64),
    new TextEncoder().encode(`${h64}.${p64}`),
  );
  if (!valida) throw erroSessao();

  const agora = Math.floor(Date.now() / 1000);
  const audiencias = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiencias.includes(env.ACCESS_AUD)) throw erroSessao();
  if (payload.iss !== `https://${dominio}`) throw erroSessao();
  if (typeof payload.exp !== 'number' || payload.exp < agora - 60) throw erroSessao();
  if (typeof payload.nbf === 'number' && payload.nbf > agora + 60) throw erroSessao();
  return payload;
}

// Usado só nos testes.
export function _limparCacheChaves() {
  cacheChaves = { dominio: '', expira: 0, chaves: new Map() };
}
