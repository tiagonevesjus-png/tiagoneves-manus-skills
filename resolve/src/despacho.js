// Motor de despacho: escolhe profissionais elegíveis, cria ofertas com prazo,
// expira ofertas vencidas e encaminha ao próximo da fila.
//
// O Worker não tem processo contínuo. A validade das ofertas é conferida:
//  1) a cada consulta de estado dos aparelhos (a cada 5 s com o app aberto);
//  2) em toda ação sobre pedido ou oferta;
//  3) pelo agendamento (cron) de 1 em 1 minuto, quando ninguém está com o app aberto.
// Toda mudança usa comandos condicionais em lote (atômicos no D1) e índices únicos,
// então duas requisições simultâneas não criam duas ofertas nem duas reservas.

import { distanciaMetros, caixa } from './geo.js';
import { cabeNaDisponibilidade, conflita } from './agenda.js';
import { novoId, marcadores } from './util.js';

export const ETAPAS_ATIVAS = ['aceito', 'a_caminho', 'chegou', 'em_andamento'];
const MAX_IDS = 90; // limite de parâmetros por consulta no D1

// Profissionais online, com sinal recente, na categoria e dentro da área.
// Devolve, por profissional, os serviços da categoria do mais barato para o mais caro.
export async function candidatosBase(db, cfg, filtro) {
  const { categoria, lat, lng, raioKm, precoMaxCentavos, clienteId, pedidoId, profissionalId, servicoId, agora } = filtro;
  const bb = caixa(lat, lng, raioKm);
  const params = [categoria, agora - cfg.sinalMs, clienteId, bb.latMin, bb.latMax, bb.lngMin, bb.lngMax];
  let sql = `SELECT p.usuario_id AS profissional_id, p.lat, p.lng, p.fuso, p.intervalo_min, u.nome,
      s.id AS servico_id, s.titulo, s.preco_inicial_centavos, s.duracao_min
    FROM profissionais p
    JOIN usuarios u ON u.id = p.usuario_id
    JOIN servicos s ON s.profissional_id = p.usuario_id AND s.ativo = 1 AND s.categoria = ?
    WHERE p.ativo = 1 AND p.online = 1 AND p.ultimo_sinal >= ?
      AND p.usuario_id <> ?
      AND p.lat BETWEEN ? AND ? AND p.lng BETWEEN ? AND ?
      AND NOT EXISTS (SELECT 1 FROM ofertas o WHERE o.profissional_id = p.usuario_id AND o.status = 'pendente')`;
  if (precoMaxCentavos !== null && precoMaxCentavos !== undefined) {
    sql += ' AND s.preco_inicial_centavos <= ?';
    params.push(precoMaxCentavos);
  }
  if (pedidoId) {
    sql += ' AND NOT EXISTS (SELECT 1 FROM ofertas o2 WHERE o2.pedido_id = ? AND o2.profissional_id = p.usuario_id)';
    params.push(pedidoId);
  }
  if (profissionalId) {
    sql += ' AND p.usuario_id = ?';
    params.push(profissionalId);
  }
  if (servicoId) {
    sql += ' AND s.id = ?';
    params.push(servicoId);
  }
  const { results } = await db.prepare(sql).bind(...params).all();

  const porPro = new Map();
  for (const r of results) {
    const d = distanciaMetros(lat, lng, r.lat, r.lng);
    if (d > raioKm * 1000) continue;
    const item = porPro.get(r.profissional_id) || {
      profissional_id: r.profissional_id,
      nome: r.nome,
      lat: r.lat,
      lng: r.lng,
      fuso: r.fuso,
      intervalo_min: r.intervalo_min,
      distancia_m: Math.round(d),
      servicos: [],
    };
    item.servicos.push({
      servico_id: r.servico_id,
      titulo: r.titulo,
      preco_inicial_centavos: r.preco_inicial_centavos,
      duracao_min: r.duracao_min,
    });
    porPro.set(r.profissional_id, item);
  }
  const lista = [...porPro.values()].sort((a, b) => a.distancia_m - b.distancia_m).slice(0, MAX_IDS);
  for (const c of lista) {
    c.servicos.sort((a, b) => a.preco_inicial_centavos - b.preco_inicial_centavos || a.duracao_min - b.duracao_min);
  }
  return lista;
}

// Carrega de uma vez as informações de agenda dos candidatos.
export async function contextoAgenda(db, candidatos, agora, comDisponibilidade) {
  const ids = candidatos.map((c) => c.profissional_id);
  const ctx = { reservas: new Map(), ocupados: new Set(), disponibilidade: new Map() };
  if (!ids.length) return ctx;
  const m = marcadores(ids.length);
  const [reservas, ocupados, disp] = await Promise.all([
    db
      .prepare(
        `SELECT r.profissional_id, r.inicio, r.fim, p.status FROM reservas r JOIN pedidos p ON p.id = r.pedido_id
          WHERE r.ativa = 1 AND r.fim > ? AND r.profissional_id IN (${m})`,
      )
      .bind(agora, ...ids)
      .all(),
    db
      .prepare(
        `SELECT DISTINCT profissional_id FROM pedidos WHERE modo = 'imediato'
          AND status IN ('aceito', 'a_caminho', 'chegou', 'em_andamento') AND profissional_id IN (${m})`,
      )
      .bind(...ids)
      .all(),
    comDisponibilidade
      ? db
          .prepare(`SELECT profissional_id, dia_semana, inicio_min, fim_min FROM disponibilidade WHERE profissional_id IN (${m})`)
          .bind(...ids)
          .all()
      : Promise.resolve({ results: [] }),
  ]);
  for (const r of reservas.results) {
    const l = ctx.reservas.get(r.profissional_id) || [];
    l.push(r);
    ctx.reservas.set(r.profissional_id, l);
  }
  for (const r of ocupados.results) ctx.ocupados.add(r.profissional_id);
  for (const r of disp.results) {
    const l = ctx.disponibilidade.get(r.profissional_id) || [];
    l.push(r);
    ctx.disponibilidade.set(r.profissional_id, l);
  }
  return ctx;
}

// Primeiro serviço do candidato que cabe na agenda, ou null.
// O intervalo depois de um atendimento concluído é tempo de deslocamento até o próximo
// compromisso agendado. Num chamado imediato o deslocamento já faz parte do atendimento,
// então quem acabou de concluir volta a receber chamados imediatos na hora.
export function servicoQueCabe(candidato, ctx, modo, inicio, agora) {
  if (modo === 'imediato' && ctx.ocupados.has(candidato.profissional_id)) return null;
  const reservas = (ctx.reservas.get(candidato.profissional_id) || []).filter(
    (r) => modo !== 'imediato' || r.status !== 'concluido',
  );
  const intervalos = ctx.disponibilidade.get(candidato.profissional_id) || [];
  for (const s of candidato.servicos) {
    const ini = modo === 'imediato' ? agora : inicio;
    const fimServico = ini + s.duracao_min * 60000;
    const fimBloco = fimServico + candidato.intervalo_min * 60000;
    if (modo === 'agendado' && !cabeNaDisponibilidade(ini, fimServico, candidato.fuso, intervalos)) continue;
    if (conflita(ini, fimBloco, reservas)) continue;
    return s;
  }
  return null;
}

export async function buscarElegiveis(db, cfg, filtro) {
  const candidatos = await candidatosBase(db, cfg, filtro);
  if (!candidatos.length) return [];
  const ctx = await contextoAgenda(db, candidatos, filtro.agora, filtro.modo === 'agendado');
  const lista = [];
  for (const c of candidatos) {
    const s = servicoQueCabe(c, ctx, filtro.modo, filtro.inicio, filtro.agora);
    if (s) lista.push({ ...c, servico: s });
  }
  lista.sort(
    (a, b) => a.distancia_m - b.distancia_m || a.servico.preco_inicial_centavos - b.servico.preco_inicial_centavos,
  );
  return lista;
}

export async function expirarOferta(db, ofertaId, agora) {
  await db.batch([
    db
      .prepare("UPDATE ofertas SET status = 'expirada', respondida_em = ? WHERE id = ? AND status = 'pendente' AND expira_em <= ?")
      .bind(agora, ofertaId, agora),
    db
      .prepare(
        `INSERT INTO eventos (pedido_id, ator_id, tipo, detalhe, criado_em)
         SELECT pedido_id, NULL, 'oferta_expirada', 'Sem resposta no prazo', ? FROM ofertas
         WHERE id = ? AND status = 'expirada' AND respondida_em = ?`,
      )
      .bind(agora, ofertaId, agora),
  ]);
}

// Libera uma oferta pendente por outro motivo (recusa, profissional offline, conflito).
export async function encerrarOferta(db, ofertaId, profissionalId, status, tipoEvento, detalhe, agora) {
  const r = await db.batch([
    db
      .prepare("UPDATE ofertas SET status = ?, respondida_em = ? WHERE id = ? AND profissional_id = ? AND status = 'pendente'")
      .bind(status, agora, ofertaId, profissionalId),
    db
      .prepare(
        `INSERT INTO eventos (pedido_id, ator_id, tipo, detalhe, criado_em)
         SELECT pedido_id, ?, ?, ?, ? FROM ofertas WHERE id = ? AND status = ? AND respondida_em = ?`,
      )
      .bind(profissionalId, tipoEvento, detalhe, agora, ofertaId, status, agora),
  ]);
  return r[0].meta.changes === 1;
}

async function encerrarSemProfissional(db, pedidoId, agora, detalhe) {
  await db.batch([
    db
      .prepare(
        `UPDATE pedidos SET status = 'sem_profissional', encerrado_busca_em = ?, atualizado_em = ?, versao = versao + 1
         WHERE id = ? AND status = 'buscando'
           AND NOT EXISTS (SELECT 1 FROM ofertas WHERE pedido_id = ? AND status = 'pendente')`,
      )
      .bind(agora, agora, pedidoId, pedidoId),
    db
      .prepare(
        `INSERT INTO eventos (pedido_id, ator_id, tipo, detalhe, criado_em)
         SELECT ?, NULL, 'sem_profissional', ?, ? WHERE EXISTS
           (SELECT 1 FROM pedidos WHERE id = ? AND status = 'sem_profissional' AND encerrado_busca_em = ?)`,
      )
      .bind(pedidoId, detalhe, agora, pedidoId, agora),
  ]);
}

async function criarOferta(db, cfg, pedido, candidato, agora) {
  const id = novoId();
  const s = candidato.servico;
  try {
    const r = await db.batch([
      db
        .prepare(
          `INSERT INTO ofertas (id, pedido_id, profissional_id, servico_id, ordem, status, distancia_m,
             preco_inicial_centavos, duracao_min, servico_titulo, criada_em, expira_em)
           SELECT ?, p.id, ?, ?, p.tentativas + 1, 'pendente', ?, ?, ?, ?, ?, ?
           FROM pedidos p WHERE p.id = ? AND p.status = 'buscando' AND p.tentativas = ?`,
        )
        .bind(
          id,
          candidato.profissional_id,
          s.servico_id,
          candidato.distancia_m,
          s.preco_inicial_centavos,
          s.duracao_min,
          s.titulo,
          agora,
          agora + cfg.ofertaMs,
          pedido.id,
          pedido.tentativas,
        ),
      db
        .prepare(
          `UPDATE pedidos SET tentativas = tentativas + 1, atualizado_em = ?, versao = versao + 1
           WHERE id = ? AND status = 'buscando' AND tentativas = ? AND EXISTS (SELECT 1 FROM ofertas WHERE id = ?)`,
        )
        .bind(agora, pedido.id, pedido.tentativas, id),
      db
        .prepare(
          `INSERT INTO eventos (pedido_id, ator_id, tipo, detalhe, criado_em)
           SELECT ?, NULL, 'oferta_enviada', ?, ? WHERE EXISTS (SELECT 1 FROM ofertas WHERE id = ?)`,
        )
        .bind(pedido.id, `Tentativa ${pedido.tentativas + 1}`, agora, id),
    ]);
    return r[0].meta.changes === 1;
  } catch (e) {
    // Índice único: o profissional recebeu outra oferta ou outro processo já despachou este pedido.
    if (/UNIQUE constraint failed/i.test(String((e && e.message) || e))) return false;
    throw e;
  }
}

// Garante que um pedido em busca tenha uma oferta válida, ou encerra a busca.
export async function despachar(db, cfg, pedidoId, agora) {
  for (let volta = 0; volta < 8; volta++) {
    const pedido = await db.prepare('SELECT * FROM pedidos WHERE id = ?').bind(pedidoId).first();
    if (!pedido || pedido.status !== 'buscando') return;

    const pendente = await db
      .prepare("SELECT id, expira_em FROM ofertas WHERE pedido_id = ? AND status = 'pendente'")
      .bind(pedidoId)
      .first();
    if (pendente) {
      if (pendente.expira_em > agora) return;
      await expirarOferta(db, pendente.id, agora);
      continue;
    }

    const limite = pedido.encaminhar ? pedido.max_tentativas : 1;
    if (pedido.tentativas >= limite) {
      await encerrarSemProfissional(
        db,
        pedidoId,
        agora,
        pedido.encaminhar ? `Limite de ${limite} tentativas atingido` : 'O profissional escolhido não aceitou',
      );
      return;
    }

    const base = {
      categoria: pedido.categoria,
      lat: pedido.lat,
      lng: pedido.lng,
      raioKm: pedido.raio_km,
      precoMaxCentavos: pedido.preco_max_centavos,
      modo: pedido.modo,
      inicio: pedido.inicio_agendado,
      clienteId: pedido.cliente_id,
      pedidoId: pedido.id,
      agora,
    };

    let candidatos = [];
    if (pedido.tentativas === 0 && pedido.profissional_escolhido_id) {
      // Profissional escolhido pelo cliente: o teto de preço vale só para o encaminhamento.
      candidatos = await buscarElegiveis(db, cfg, {
        ...base,
        precoMaxCentavos: null,
        profissionalId: pedido.profissional_escolhido_id,
        servicoId: pedido.servico_escolhido_id,
      });
    }
    if (!candidatos.length && (pedido.encaminhar || !pedido.profissional_escolhido_id)) {
      candidatos = await buscarElegiveis(db, cfg, base);
    }
    if (!candidatos.length) {
      const detalhe =
        pedido.profissional_escolhido_id && !pedido.encaminhar
          ? 'O profissional escolhido não está disponível'
          : 'Nenhum profissional disponível dentro dos limites do pedido';
      await encerrarSemProfissional(db, pedidoId, agora, detalhe);
      return;
    }

    if (await criarOferta(db, cfg, pedido, candidatos[0], agora)) return;
    // Disputa com outra requisição: relê o pedido e tenta de novo.
  }
}

// Expira ofertas vencidas e reconcilia pedidos em busca sem oferta pendente.
export async function processarVencidas(db, cfg, agora, limite = 50) {
  const vencidas = await db
    .prepare("SELECT id, pedido_id FROM ofertas WHERE status = 'pendente' AND expira_em <= ? LIMIT ?")
    .bind(agora, limite)
    .all();
  for (const o of vencidas.results) await expirarOferta(db, o.id, agora);

  const orfaos = await db
    .prepare(
      `SELECT id FROM pedidos p WHERE p.status = 'buscando'
         AND NOT EXISTS (SELECT 1 FROM ofertas o WHERE o.pedido_id = p.id AND o.status = 'pendente') LIMIT ?`,
    )
    .bind(limite)
    .all();
  const ids = new Set([...vencidas.results.map((o) => o.pedido_id), ...orfaos.results.map((p) => p.id)]);
  for (const id of ids) await despachar(db, cfg, id, agora);
  return ids.size;
}
