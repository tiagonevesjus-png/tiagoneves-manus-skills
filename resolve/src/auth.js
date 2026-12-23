// Login próprio do Resolve, sem serviço externo: código de acesso pessoal e sessão em cookie.
//
// - Cada pessoa recebe um código de 16 caracteres pelo convite. O banco guarda só o SHA-256.
// - Ao entrar, o servidor cria uma sessão: o cookie é HttpOnly (o JavaScript da página não o lê),
//   vale por SESSAO_DIAS (90 por padrão) e o banco guarda só o SHA-256 do valor.
// - Tentativas com código errado são contadas por IP (guardado como SHA-256). Passando de
//   LOGIN_MAX_FALHAS dentro de LOGIN_BLOQUEIO_MINUTOS, o IP fica bloqueado por esse tempo,
//   mesmo que acerte o código.

import { HttpError, json, lerCookie, lerCorpo } from './http.js';
import { normalizarCodigo, hashCodigo, hashSessao, hashIp, gerarTokenSessao, tokenSessaoValido } from './codigos.js';

const UMA_HORA = 3600000;

// Em HTTPS o cookie usa o prefixo __Host- (só vale neste endereço exato e exige Secure).
// Sem HTTPS (desenvolvimento em localhost) o nome é outro, porque o prefixo exige Secure.
export function nomeCookie(url) {
  return url.protocol === 'https:' ? '__Host-resolve_sessao' : 'resolve_sessao';
}

function cookieSessao(url, valor, maxAgeS) {
  const seguro = url.protocol === 'https:' ? '; Secure' : '';
  return `${nomeCookie(url)}=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}${seguro}`;
}

function erroSessao() {
  return new HttpError(401, 'Sua sessão terminou. Entre com seu código de acesso.', 'sessao');
}

async function idSessaoDoPedido(request, url) {
  const token = lerCookie(request, nomeCookie(url));
  return tokenSessaoValido(token) ? hashSessao(token) : null;
}

// Devolve { usuario, sessaoId } ou recusa com 401.
export async function identificar(request, env, url, agora) {
  const id = await idSessaoDoPedido(request, url);
  if (!id) throw erroSessao();
  const linha = await env.DB.prepare(
    `SELECT u.id, u.nome, u.telefone, u.admin, u.criado_em, s.id AS sessao_id, s.ultimo_uso AS sessao_ultimo_uso
       FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.id = ? AND s.expira_em > ? AND u.revogado_em IS NULL`,
  )
    .bind(id, agora)
    .first();
  if (!linha) throw erroSessao();
  // Registro de uso no máximo uma vez por hora: a consulta a cada 5 s não gera gravações.
  if (linha.sessao_ultimo_uso < agora - UMA_HORA) {
    await env.DB.batch([
      env.DB.prepare('UPDATE sessoes SET ultimo_uso = ? WHERE id = ?').bind(agora, id),
      env.DB.prepare('UPDATE usuarios SET ultimo_acesso = ? WHERE id = ?').bind(agora, linha.id),
    ]);
  }
  const { sessao_id: sessaoId, sessao_ultimo_uso: _uso, ...usuario } = linha;
  return { usuario, sessaoId };
}

function textoMinutos(ms) {
  const min = Math.max(1, Math.ceil(ms / 60000));
  return min === 1 ? '1 minuto' : `${min} minutos`;
}

function erroBloqueio(restanteMs) {
  return new HttpError(
    429,
    `Muitas tentativas com código errado. Por segurança, tente de novo em ${textoMinutos(restanteMs)}.`,
    'bloqueado',
    { espera_s: Math.ceil(restanteMs / 1000) },
  );
}

// Conta uma falha na janela atual; ao atingir o limite, grava o fim do bloqueio.
// No UPDATE do SQLite todas as expressões leem os valores antigos da linha.
const REGISTRAR_FALHA = `
  INSERT INTO tentativas_login (chave, falhas, janela_inicio, bloqueado_ate) VALUES (?1, 1, ?2, 0)
  ON CONFLICT (chave) DO UPDATE SET
    falhas = CASE WHEN janela_inicio <= ?3 THEN 1 ELSE falhas + 1 END,
    janela_inicio = CASE WHEN janela_inicio <= ?3 THEN ?2 ELSE janela_inicio END,
    bloqueado_ate = CASE WHEN (CASE WHEN janela_inicio <= ?3 THEN 1 ELSE falhas + 1 END) >= ?4 THEN ?5 ELSE bloqueado_ate END
  RETURNING falhas, bloqueado_ate`;

export async function entrar(request, env, url, cfg, agora) {
  const corpo = await lerCorpo(request);
  const db = env.DB;
  // Na Cloudflare, CF-Connecting-IP traz o IP de quem acessa. A documentação não diz se um valor
  // enviado pelo próprio aparelho é substituído; se não for, o bloqueio por IP pode ser contornado,
  // mas adivinhar um código de 80 bits continua impraticável (veja codigos.js).
  const chave = await hashIp(request.headers.get('CF-Connecting-IP') || 'sem-ip');
  const tentativa = await db.prepare('SELECT bloqueado_ate FROM tentativas_login WHERE chave = ?').bind(chave).first();
  if (tentativa && tentativa.bloqueado_ate > agora) throw erroBloqueio(tentativa.bloqueado_ate - agora);

  const codigo = normalizarCodigo(corpo.codigo);
  if (!codigo) {
    throw new HttpError(400, 'O código de acesso tem 16 letras e números, como ABCD-EFGH-JKMN-PQRS.', 'codigo_formato');
  }
  const usuario = await db
    .prepare('SELECT id FROM usuarios WHERE codigo_hash = ? AND revogado_em IS NULL')
    .bind(await hashCodigo(codigo))
    .first();

  if (!usuario) {
    const r = await db
      .prepare(REGISTRAR_FALHA)
      .bind(chave, agora, agora - cfg.loginBloqueioMs, cfg.loginMaxFalhas, agora + cfg.loginBloqueioMs)
      .first();
    if (r.bloqueado_ate > agora) throw erroBloqueio(r.bloqueado_ate - agora);
    const restantes = Math.max(0, cfg.loginMaxFalhas - r.falhas);
    throw new HttpError(
      401,
      `Código não reconhecido. Confira e tente de novo: ${restantes === 1 ? 'resta 1 tentativa' : `restam ${restantes} tentativas`} antes de um bloqueio de ${textoMinutos(cfg.loginBloqueioMs)}.`,
      'codigo_invalido',
      { restantes },
    );
  }

  const token = gerarTokenSessao();
  const id = await hashSessao(token);
  const anterior = await idSessaoDoPedido(request, url);
  const operacoes = [
    db
      .prepare('INSERT INTO sessoes (id, usuario_id, criada_em, expira_em, ultimo_uso) VALUES (?, ?, ?, ?, ?)')
      .bind(id, usuario.id, agora, agora + cfg.sessaoMs, agora),
    db.prepare('UPDATE usuarios SET ultimo_acesso = ? WHERE id = ?').bind(agora, usuario.id),
  ];
  // Quem entra com outro código no mesmo aparelho encerra a sessão anterior.
  if (anterior) operacoes.push(db.prepare('DELETE FROM sessoes WHERE id = ?').bind(anterior));
  await db.batch(operacoes);
  return json({ ok: true }, 200, { 'Set-Cookie': cookieSessao(url, token, Math.floor(cfg.sessaoMs / 1000)) });
}

export async function sair(request, env, url) {
  const id = await idSessaoDoPedido(request, url);
  if (id) await env.DB.prepare('DELETE FROM sessoes WHERE id = ?').bind(id).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookieSessao(url, '', 0) });
}

// Limpeza feita pelo agendamento de 1 em 1 minuto: sessões vencidas e contagens de tentativas
// já fora da janela e sem bloqueio em vigor.
export async function limparAcessosVencidos(db, cfg, agora) {
  await db.batch([
    db.prepare('DELETE FROM sessoes WHERE expira_em <= ?').bind(agora),
    db
      .prepare('DELETE FROM tentativas_login WHERE bloqueado_ate <= ? AND janela_inicio <= ?')
      .bind(agora, agora - cfg.loginBloqueioMs),
  ]);
}
