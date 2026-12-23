// Códigos de acesso e valores de sessão.
//
// Código de acesso: 16 caracteres sorteados do alfabeto Crockford Base32 (sem I, L, O e U,
// que se confundem com 1, 0 e V), ou seja, 80 bits aleatórios. Por ser sorteado e longo,
// basta guardar o SHA-256: não existe lista de senhas comuns para testar, e o limite de
// tentativas por IP barra a força bruta. Um hash lento (PBKDF2, por exemplo) estouraria o
// limite de 10 ms de CPU por requisição do plano gratuito da Cloudflare.

const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const TAMANHO_CODIGO = 16;
const TOKEN_SESSAO = /^[A-Za-z0-9_-]{43}$/;

// 256 é múltiplo de 32: cada byte & 31 dá um símbolo com a mesma probabilidade.
export function gerarCodigo() {
  const bytes = crypto.getRandomValues(new Uint8Array(TAMANHO_CODIGO));
  let codigo = '';
  for (const b of bytes) codigo += ALFABETO[b & 31];
  return codigo;
}

// "ABCDEFGHJKMNPQRS" -> "ABCD-EFGH-JKMN-PQRS"
export function formatarCodigo(codigo) {
  return codigo.match(/.{1,4}/g).join('-');
}

// Aceita minúsculas, espaços, hífens e as trocas mais comuns ao digitar (O por 0, I e L por 1).
export function normalizarCodigo(texto) {
  if (typeof texto !== 'string' || texto.length > 64) return null;
  const s = texto
    .toUpperCase()
    .replace(/[\s._-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (s.length !== TAMANHO_CODIGO) return null;
  for (const ch of s) if (!ALFABETO.includes(ch)) return null;
  return s;
}

async function sha256Hex(texto) {
  const resumo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(resumo), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Prefixos diferentes separam os usos: o resumo de um código nunca coincide com o de uma sessão.
export const hashCodigo = (codigoNormalizado) => sha256Hex(`resolve-codigo:${codigoNormalizado}`);
export const hashSessao = (token) => sha256Hex(`resolve-sessao:${token}`);
export const hashIp = (ip) => sha256Hex(`resolve-ip:${ip}`);

// Valor do cookie de sessão: 32 bytes aleatórios em base64url (43 caracteres).
export function gerarTokenSessao() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const tokenSessaoValido = (token) => typeof token === 'string' && TOKEN_SESSAO.test(token);
