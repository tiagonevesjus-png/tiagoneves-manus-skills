// Códigos de acesso das pessoas do piloto: troca do próprio código e administração
// (convidar, gerar novo código, revogar). O código aparece uma única vez, na resposta;
// depois disso só existe o SHA-256 no banco.

import { HttpError } from './http.js';
import { gerarCodigo, formatarCodigo, hashCodigo } from './codigos.js';
import { texto } from './validar.js';
import { novoId } from './util.js';
import { encerrarOferta, despachar } from './despacho.js';

function exigirAdmin(usuario) {
  if (!usuario.admin) throw new HttpError(403, 'Somente a administração do piloto pode fazer isso.', 'admin');
}

async function sortearCodigo() {
  const codigo = gerarCodigo();
  return { codigo: formatarCodigo(codigo), hash: await hashCodigo(codigo) };
}

async function obterPessoa(db, id) {
  const p = await db.prepare('SELECT id, admin, revogado_em FROM usuarios WHERE id = ?').bind(id).first();
  if (!p) throw new HttpError(404, 'Pessoa não encontrada.', 'nao_encontrado');
  return p;
}

function visaoPessoa(p, eu) {
  return {
    id: p.id,
    rotulo: p.rotulo,
    nome: p.nome,
    admin: !!p.admin,
    ativo: p.revogado_em === null,
    revogado_em: p.revogado_em,
    ultimo_acesso: p.ultimo_acesso,
    codigo_criado_em: p.codigo_criado_em,
    aparelhos: p.aparelhos ?? 0,
    criado_em: p.criado_em,
    eu: p.id === eu,
  };
}

// Novo código para quem está usando o app. O código anterior deixa de valer e os outros
// aparelhos da pessoa saem; este aparelho continua conectado.
export async function novoCodigoProprio({ db, usuario, sessaoId, agora }) {
  const { codigo, hash } = await sortearCodigo();
  await db.batch([
    db
      .prepare('UPDATE usuarios SET codigo_hash = ?, codigo_criado_em = ?, atualizado_em = ? WHERE id = ?')
      .bind(hash, agora, agora, usuario.id),
    db.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND id <> ?').bind(usuario.id, sessaoId),
  ]);
  return { codigo };
}

export async function listarPessoas({ db, usuario, agora }) {
  exigirAdmin(usuario);
  const r = await db
    .prepare(
      `SELECT u.id, u.rotulo, u.nome, u.admin, u.revogado_em, u.ultimo_acesso, u.codigo_criado_em, u.criado_em,
              (SELECT COUNT(*) FROM sessoes s WHERE s.usuario_id = u.id AND s.expira_em > ?) AS aparelhos
         FROM usuarios u ORDER BY u.criado_em`,
    )
    .bind(agora)
    .all();
  return { pessoas: r.results.map((p) => visaoPessoa(p, usuario.id)) };
}

export async function convidar({ db, usuario, agora }, corpo) {
  exigirAdmin(usuario);
  const rotulo = texto(corpo.rotulo, 'rotulo', { min: 2, max: 60 });
  const { codigo, hash } = await sortearCodigo();
  const id = novoId();
  await db
    .prepare('INSERT INTO usuarios (id, rotulo, codigo_hash, codigo_criado_em, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, rotulo, hash, agora, agora, agora)
    .run();
  const pessoa = { id, rotulo, nome: '', admin: 0, revogado_em: null, ultimo_acesso: null, codigo_criado_em: agora, aparelhos: 0, criado_em: agora };
  return { pessoa: visaoPessoa(pessoa, usuario.id), codigo };
}

// Gera novo código para outra pessoa (também reativa quem teve o acesso revogado)
// e desconecta todos os aparelhos dela.
export async function novoCodigoDe(ctx, id) {
  const { db, usuario, agora } = ctx;
  exigirAdmin(usuario);
  if (id === usuario.id) return novoCodigoProprio(ctx);
  await obterPessoa(db, id);
  const { codigo, hash } = await sortearCodigo();
  await db.batch([
    db
      .prepare('UPDATE usuarios SET codigo_hash = ?, codigo_criado_em = ?, revogado_em = NULL, atualizado_em = ? WHERE id = ?')
      .bind(hash, agora, agora, id),
    db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').bind(id),
  ]);
  return { codigo };
}

// Revoga o acesso: o código deixa de valer, todos os aparelhos saem e, se a pessoa
// atende como profissional, fica offline e a oferta em aberto segue para o próximo.
// Pedidos e atendimentos já existentes continuam no histórico.
export async function revogar(ctx, id) {
  const { db, cfg, usuario, agora } = ctx;
  exigirAdmin(usuario);
  if (id === usuario.id) throw new HttpError(400, 'Você não pode revogar o próprio acesso.', 'validacao');
  const pessoa = await obterPessoa(db, id);
  if (pessoa.revogado_em !== null) return { ok: true };
  await db.batch([
    db
      .prepare('UPDATE usuarios SET revogado_em = ?, codigo_hash = NULL, atualizado_em = ? WHERE id = ?')
      .bind(agora, agora, id),
    db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').bind(id),
    db.prepare('UPDATE profissionais SET online = 0, atualizado_em = ? WHERE usuario_id = ?').bind(agora, id),
  ]);
  const pendente = await db
    .prepare("SELECT id, pedido_id FROM ofertas WHERE profissional_id = ? AND status = 'pendente'")
    .bind(id)
    .first();
  if (pendente) {
    await encerrarOferta(db, pendente.id, id, 'recusada', 'oferta_recusada', 'Profissional indisponível', agora);
    await despachar(db, cfg, pendente.pedido_id, agora);
  }
  return { ok: true };
}
