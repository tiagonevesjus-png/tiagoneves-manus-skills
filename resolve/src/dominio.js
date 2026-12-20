// Operações de negócio. Cada função recebe { db, cfg, usuario, agora }.

import { HttpError } from './http.js';
import { novoId, marcadores } from './util.js';
import { CATEGORIAS, RAIOS_KM } from '../public/js/categorias.js';
import { texto, inteiro, booleano, umDe, latitude, longitude, telefone } from './validar.js';
import { fusoValido, validarIntervalos, dataValida, iniciosDoDia } from './agenda.js';
import {
  despachar,
  expirarOferta,
  encerrarOferta,
  candidatosBase,
  contextoAgenda,
  servicoQueCabe,
  buscarElegiveis,
  processarVencidas,
  ETAPAS_ATIVAS,
} from './despacho.js';
import {
  visaoPedidoCliente,
  visaoPedidoProfissional,
  visaoOferta,
  visaoUsuario,
  visaoProfissional,
  visaoEventos,
} from './visoes.js';
import { aproximar } from './geo.js';
import { nomeCurto } from './util.js';

const IDS_CATEGORIAS = CATEGORIAS.map((c) => c.id);
const ETAPAS = ['aceito', 'a_caminho', 'chegou', 'em_andamento', 'concluido'];
const NOMES_ETAPAS = { a_caminho: 'A caminho', chegou: 'Chegou ao local', em_andamento: 'Atendimento iniciado', concluido: 'Atendimento concluído' };

// ---------------------------------------------------------------- usuário

export async function garantirUsuario(db, email, agora) {
  let u = await db.prepare('SELECT * FROM usuarios WHERE email = ?').bind(email).first();
  if (!u) {
    await db
      .prepare('INSERT INTO usuarios (id, email, criado_em, atualizado_em) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING')
      .bind(novoId(), email, agora, agora)
      .run();
    u = await db.prepare('SELECT * FROM usuarios WHERE email = ?').bind(email).first();
  }
  return u;
}

export async function obterEu({ db, cfg, usuario, agora }) {
  const pro = await db.prepare('SELECT * FROM profissionais WHERE usuario_id = ?').bind(usuario.id).first();
  return {
    usuario: visaoUsuario(usuario),
    profissional: visaoProfissional(pro, cfg, agora),
    config: {
      oferta_segundos: Math.round(cfg.ofertaMs / 1000),
      sinal_segundos: Math.round(cfg.sinalMs / 1000),
      max_tentativas: cfg.maxTentativas,
      antecedencia_min: cfg.antecedenciaMin,
      horizonte_dias: cfg.horizonteDias,
      poll_ms: cfg.pollMs,
      raios_km: RAIOS_KM,
    },
  };
}

export async function atualizarEu({ db, usuario, agora }, corpo) {
  const nome = texto(corpo.nome, 'nome', { min: 2, max: 80 });
  const tel = telefone(corpo.telefone);
  await db.prepare('UPDATE usuarios SET nome = ?, telefone = ?, atualizado_em = ? WHERE id = ?').bind(nome, tel, agora, usuario.id).run();
  return { ok: true };
}

// ---------------------------------------------------------------- profissional

async function obterPro(db, usuarioId) {
  return db.prepare('SELECT * FROM profissionais WHERE usuario_id = ?').bind(usuarioId).first();
}

async function garantirPro(db, usuarioId, agora) {
  await db
    .prepare('INSERT INTO profissionais (usuario_id, criado_em, atualizado_em) VALUES (?, ?, ?) ON CONFLICT(usuario_id) DO NOTHING')
    .bind(usuarioId, agora, agora)
    .run();
  return obterPro(db, usuarioId);
}

export async function obterPainelPro({ db, cfg, usuario, agora }) {
  const pro = await obterPro(db, usuario.id);
  const [servicos, disponibilidade, proximos] = await Promise.all([
    db.prepare('SELECT * FROM servicos WHERE profissional_id = ? AND ativo = 1 ORDER BY categoria, titulo').bind(usuario.id).all(),
    db
      .prepare('SELECT dia_semana, inicio_min, fim_min FROM disponibilidade WHERE profissional_id = ? ORDER BY dia_semana, inicio_min')
      .bind(usuario.id)
      .all(),
    db
      .prepare(
        `SELECT p.*, u.nome AS cliente_nome, u.telefone AS cliente_telefone FROM pedidos p JOIN usuarios u ON u.id = p.cliente_id
         WHERE p.profissional_id = ? AND p.status IN ('aceito', 'a_caminho', 'chegou', 'em_andamento')
         ORDER BY COALESCE(p.inicio_agendado, p.aceito_em) ASC LIMIT 50`,
      )
      .bind(usuario.id)
      .all(),
  ]);
  return {
    profissional: visaoProfissional(pro, cfg, agora),
    servicos: servicos.results.map(visaoServico),
    disponibilidade: disponibilidade.results,
    agenda: proximos.results.map(visaoPedidoProfissional),
  };
}

function visaoServico(s) {
  return {
    id: s.id,
    categoria: s.categoria,
    titulo: s.titulo,
    descricao: s.descricao,
    preco_inicial_centavos: s.preco_inicial_centavos,
    duracao_min: s.duracao_min,
  };
}

export async function configurarPro({ db, usuario, agora }, corpo) {
  await garantirPro(db, usuario.id, agora);
  const campos = [];
  const valores = [];
  if (corpo.ativo !== undefined) {
    campos.push('ativo = ?');
    valores.push(booleano(corpo.ativo) ? 1 : 0);
    if (!booleano(corpo.ativo)) campos.push('online = 0');
  }
  if (corpo.fuso !== undefined) {
    if (!fusoValido(corpo.fuso)) throw new HttpError(400, 'Fuso horário inválido.', 'validacao', { campo: 'fuso' });
    campos.push('fuso = ?');
    valores.push(corpo.fuso);
  }
  if (corpo.intervalo_min !== undefined) {
    campos.push('intervalo_min = ?');
    valores.push(inteiro(corpo.intervalo_min, 'intervalo_min', { min: 0, max: 240 }));
  }
  if (corpo.lat !== undefined || corpo.lng !== undefined) {
    campos.push('lat = ?', 'lng = ?');
    valores.push(latitude(corpo.lat), longitude(corpo.lng));
  }
  if (campos.length) {
    await db
      .prepare(`UPDATE profissionais SET ${campos.join(', ')}, atualizado_em = ? WHERE usuario_id = ?`)
      .bind(...valores, agora, usuario.id)
      .run();
  }
  return { ok: true };
}

export async function definirOnline(ctx, corpo) {
  const { db, cfg, usuario, agora } = ctx;
  const online = booleano(corpo.online);
  const pro = await garantirPro(db, usuario.id, agora);
  if (!online) {
    await db
      .prepare('UPDATE profissionais SET online = 0, atualizado_em = ? WHERE usuario_id = ?')
      .bind(agora, usuario.id)
      .run();
    // Oferta em aberto não fica presa: segue para o próximo profissional na hora.
    const pendente = await db
      .prepare("SELECT id, pedido_id FROM ofertas WHERE profissional_id = ? AND status = 'pendente'")
      .bind(usuario.id)
      .first();
    if (pendente) {
      await encerrarOferta(db, pendente.id, usuario.id, 'recusada', 'oferta_recusada', 'Profissional ficou offline', agora);
      await despachar(db, cfg, pendente.pedido_id, agora);
    }
    return { ok: true, online: false };
  }

  const lat = corpo.lat !== undefined ? latitude(corpo.lat) : pro.lat;
  const lng = corpo.lng !== undefined ? longitude(corpo.lng) : pro.lng;
  const faltando = [];
  if (!pro.ativo) faltando.push('ative o perfil profissional');
  if (lat === null || lat === undefined || lng === null || lng === undefined) faltando.push('defina sua localização');
  if (!usuario.nome || !usuario.telefone) faltando.push('preencha nome e telefone no perfil');
  const qtd = await db.prepare('SELECT COUNT(*) AS n FROM servicos WHERE profissional_id = ? AND ativo = 1').bind(usuario.id).first();
  if (!qtd.n) faltando.push('cadastre ao menos um serviço');
  if (faltando.length) {
    throw new HttpError(409, `Para ficar online: ${faltando.join('; ')}.`, 'pendencias', { pendencias: faltando });
  }
  await db
    .prepare(
      `UPDATE profissionais SET online = 1, ultimo_sinal = ?, online_desde = CASE WHEN online = 1 THEN online_desde ELSE ? END,
         lat = ?, lng = ?, atualizado_em = ? WHERE usuario_id = ?`,
    )
    .bind(agora, agora, lat, lng, agora, usuario.id)
    .run();
  return { ok: true, online: true };
}

function lerServico(corpo) {
  return {
    categoria: umDe(corpo.categoria, 'categoria', IDS_CATEGORIAS),
    titulo: texto(corpo.titulo, 'título', { min: 3, max: 80 }),
    descricao: texto(corpo.descricao, 'descrição', { max: 300 }),
    preco: inteiro(corpo.preco_inicial_centavos, 'preço inicial', { min: 0, max: 10000000 }),
    duracao: inteiro(corpo.duracao_min, 'duração', { min: 15, max: 720 }),
  };
}

export async function criarServico({ db, usuario, agora }, corpo) {
  await garantirPro(db, usuario.id, agora);
  const s = lerServico(corpo);
  const qtd = await db.prepare('SELECT COUNT(*) AS n FROM servicos WHERE profissional_id = ? AND ativo = 1').bind(usuario.id).first();
  if (qtd.n >= 20) throw new HttpError(409, 'Limite de 20 serviços ativos.', 'limite');
  const id = novoId();
  await db
    .prepare(
      `INSERT INTO servicos (id, profissional_id, categoria, titulo, descricao, preco_inicial_centavos, duracao_min, ativo, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(id, usuario.id, s.categoria, s.titulo, s.descricao, s.preco, s.duracao, agora, agora)
    .run();
  return { id };
}

export async function atualizarServico({ db, usuario, agora }, id, corpo) {
  const s = lerServico(corpo);
  const r = await db
    .prepare(
      `UPDATE servicos SET categoria = ?, titulo = ?, descricao = ?, preco_inicial_centavos = ?, duracao_min = ?, atualizado_em = ?
       WHERE id = ? AND profissional_id = ? AND ativo = 1`,
    )
    .bind(s.categoria, s.titulo, s.descricao, s.preco, s.duracao, agora, id, usuario.id)
    .run();
  if (!r.meta.changes) throw new HttpError(404, 'Serviço não encontrado.', 'nao_encontrado');
  return { ok: true };
}

export async function removerServico({ db, usuario, agora }, id) {
  const r = await db
    .prepare('UPDATE servicos SET ativo = 0, atualizado_em = ? WHERE id = ? AND profissional_id = ? AND ativo = 1')
    .bind(agora, id, usuario.id)
    .run();
  if (!r.meta.changes) throw new HttpError(404, 'Serviço não encontrado.', 'nao_encontrado');
  return { ok: true };
}

export async function salvarDisponibilidade({ db, usuario, agora }, corpo) {
  await garantirPro(db, usuario.id, agora);
  const intervalos = corpo.intervalos;
  const erro = validarIntervalos(intervalos);
  if (erro) throw new HttpError(400, erro, 'validacao', { campo: 'intervalos' });
  const lote = [db.prepare('DELETE FROM disponibilidade WHERE profissional_id = ?').bind(usuario.id)];
  for (const i of intervalos) {
    lote.push(
      db
        .prepare('INSERT INTO disponibilidade (profissional_id, dia_semana, inicio_min, fim_min) VALUES (?, ?, ?, ?)')
        .bind(usuario.id, i.dia_semana, i.inicio_min, i.fim_min),
    );
  }
  if (corpo.fuso !== undefined) {
    if (!fusoValido(corpo.fuso)) throw new HttpError(400, 'Fuso horário inválido.', 'validacao', { campo: 'fuso' });
    lote.push(db.prepare('UPDATE profissionais SET fuso = ?, atualizado_em = ? WHERE usuario_id = ?').bind(corpo.fuso, agora, usuario.id));
  }
  if (corpo.intervalo_min !== undefined) {
    const v = inteiro(corpo.intervalo_min, 'intervalo entre atendimentos', { min: 0, max: 240 });
    lote.push(db.prepare('UPDATE profissionais SET intervalo_min = ?, atualizado_em = ? WHERE usuario_id = ?').bind(v, agora, usuario.id));
  }
  await db.batch(lote);
  return { ok: true };
}

// ---------------------------------------------------------------- busca (cliente)

function lerArea(params) {
  return {
    categoria: umDe(params.get('categoria'), 'categoria', IDS_CATEGORIAS),
    lat: latitude(params.get('lat')),
    lng: longitude(params.get('lng')),
    raioKm: umDe(Number(params.get('raio')), 'raio', RAIOS_KM),
  };
}

export async function buscarProfissionais({ db, cfg, usuario, agora }, params) {
  const area = lerArea(params);
  const modo = params.get('modo') === 'agendado' ? 'agendado' : 'imediato';
  let inicio = null;
  if (modo === 'agendado') inicio = inteiro(params.get('inicio'), 'início', { min: agora, max: agora + cfg.horizonteDias * 86400000 });
  const lista = await buscarElegiveis(db, cfg, { ...area, precoMaxCentavos: null, modo, inicio, clienteId: usuario.id, agora });
  return {
    agora,
    profissionais: lista.map((c) => ({
      profissional_id: c.profissional_id,
      nome: nomeCurto(c.nome),
      distancia_m: c.distancia_m,
      lat: aproximar(c.lat),
      lng: aproximar(c.lng),
      servico: {
        id: c.servico.servico_id,
        titulo: c.servico.titulo,
        preco_inicial_centavos: c.servico.preco_inicial_centavos,
        duracao_min: c.servico.duracao_min,
      },
    })),
  };
}

export async function horariosDisponiveis({ db, cfg, usuario, agora }, params) {
  const area = lerArea(params);
  const data = params.get('data');
  if (!dataValida(data)) throw new HttpError(400, 'Data inválida.', 'validacao', { campo: 'data' });
  const fuso = params.get('fuso') || 'America/Sao_Paulo';
  if (!fusoValido(fuso)) throw new HttpError(400, 'Fuso horário inválido.', 'validacao', { campo: 'fuso' });
  const profissionalId = params.get('profissional') || null;
  const servicoId = params.get('servico') || null;

  const candidatos = await candidatosBase(db, cfg, {
    ...area,
    precoMaxCentavos: null,
    clienteId: usuario.id,
    profissionalId,
    servicoId,
    agora,
  });
  const inicios = iniciosDoDia({
    data,
    fuso,
    passoMin: cfg.passoHorarioMin,
    agora,
    antecedenciaMin: cfg.antecedenciaMin,
    horizonteDias: cfg.horizonteDias,
  });
  if (!candidatos.length || !inicios.length) return { agora, horarios: [] };
  const ctx = await contextoAgenda(db, candidatos, agora, true);
  const horarios = [];
  for (const t of inicios) {
    let n = 0;
    for (const c of candidatos) if (servicoQueCabe(c, ctx, 'agendado', t, agora)) n++;
    if (n) horarios.push({ inicio: t, profissionais: n });
  }
  return { agora, horarios };
}

// ---------------------------------------------------------------- pedidos

export async function criarPedido(ctx, corpo) {
  const { db, cfg, usuario, agora } = ctx;
  const chave = texto(corpo.chave, 'chave', { min: 8, max: 64 });
  const existente = await db.prepare('SELECT id FROM pedidos WHERE cliente_id = ? AND chave = ?').bind(usuario.id, chave).first();
  if (existente) return obterPedido(ctx, existente.id);

  if (!usuario.nome || !usuario.telefone) {
    throw new HttpError(409, 'Preencha nome e telefone no perfil antes de contratar.', 'pendencias');
  }
  const categoria = umDe(corpo.categoria, 'categoria', IDS_CATEGORIAS);
  const modo = umDe(corpo.modo, 'modo', ['imediato', 'agendado']);
  let inicio = null;
  if (modo === 'agendado') {
    inicio = inteiro(corpo.inicio_agendado, 'horário agendado', { min: 0, max: Number.MAX_SAFE_INTEGER });
    if (inicio < agora + cfg.antecedenciaMin * 60000 - 60000) {
      throw new HttpError(400, `Agende com pelo menos ${cfg.antecedenciaMin} minutos de antecedência.`, 'validacao', { campo: 'inicio_agendado' });
    }
    if (inicio > agora + cfg.horizonteDias * 86400000) {
      throw new HttpError(400, `Agende para no máximo ${cfg.horizonteDias} dias à frente.`, 'validacao', { campo: 'inicio_agendado' });
    }
  }
  const lat = latitude(corpo.lat);
  const lng = longitude(corpo.lng);
  const endereco = texto(corpo.endereco, 'endereço', { min: 5, max: 200 });
  const bairro = texto(corpo.bairro, 'bairro', { min: 2, max: 80 });
  const referencia = texto(corpo.referencia, 'complemento/referência', { max: 200 });
  const observacoes = texto(corpo.observacoes, 'descrição do serviço', { max: 500 });
  const raio = umDe(Number(corpo.raio_km), 'raio', RAIOS_KM);
  const precoMax = inteiro(corpo.preco_max_centavos, 'preço inicial máximo', { min: 0, max: 10000000 });
  const encaminhar = booleano(corpo.encaminhar, true);
  const profissionalId = corpo.profissional_id ? texto(corpo.profissional_id, 'profissional', { max: 64 }) : null;
  let servicoId = null;
  if (profissionalId) {
    if (profissionalId === usuario.id) throw new HttpError(400, 'Você não pode contratar a si mesmo.', 'validacao');
    servicoId = texto(corpo.servico_id, 'serviço', { min: 1, max: 64 });
    const s = await db
      .prepare('SELECT id FROM servicos WHERE id = ? AND profissional_id = ? AND categoria = ? AND ativo = 1')
      .bind(servicoId, profissionalId, categoria)
      .first();
    if (!s) throw new HttpError(409, 'O serviço escolhido não está mais disponível.', 'servico_indisponivel');
  }

  const buscando = await db
    .prepare("SELECT id FROM pedidos WHERE cliente_id = ? AND status = 'buscando' LIMIT 1")
    .bind(usuario.id)
    .first();
  if (buscando) {
    throw new HttpError(409, 'Você já tem uma busca em andamento. Aguarde a resposta ou cancele.', 'busca_em_andamento', {
      pedido_id: buscando.id,
    });
  }
  const ativos = await db
    .prepare(`SELECT COUNT(*) AS n FROM pedidos WHERE cliente_id = ? AND status IN (${marcadores(ETAPAS_ATIVAS.length)})`)
    .bind(usuario.id, ...ETAPAS_ATIVAS)
    .first();
  if (ativos.n >= 5) throw new HttpError(409, 'Limite de 5 atendimentos ativos ao mesmo tempo.', 'limite');

  const id = novoId();
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO pedidos (id, cliente_id, chave, categoria, modo, inicio_agendado, lat, lng, endereco, bairro, referencia,
             observacoes, raio_km, preco_max_centavos, encaminhar, max_tentativas, profissional_escolhido_id, servico_escolhido_id,
             status, tentativas, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'buscando', 0, ?, ?)`,
        )
        .bind(
          id,
          usuario.id,
          chave,
          categoria,
          modo,
          inicio,
          lat,
          lng,
          endereco,
          bairro,
          referencia,
          observacoes,
          raio,
          precoMax,
          encaminhar ? 1 : 0,
          cfg.maxTentativas,
          profissionalId,
          servicoId,
          agora,
          agora,
        ),
      db
        .prepare("INSERT INTO eventos (pedido_id, ator_id, tipo, detalhe, criado_em) VALUES (?, ?, 'criado', '', ?)")
        .bind(id, usuario.id, agora),
    ]);
  } catch (e) {
    if (/UNIQUE constraint failed/i.test(String((e && e.message) || e))) {
      const dup = await db.prepare('SELECT id FROM pedidos WHERE cliente_id = ? AND chave = ?').bind(usuario.id, chave).first();
      if (dup) return obterPedido(ctx, dup.id);
    }
    throw e;
  }
  await despachar(db, cfg, id, agora);
  return obterPedido(ctx, id);
}

const SQL_PEDIDO = `SELECT p.*, uc.nome AS cliente_nome, uc.telefone AS cliente_telefone,
    up.nome AS profissional_nome, up.telefone AS profissional_telefone,
    (SELECT expira_em FROM ofertas o WHERE o.pedido_id = p.id AND o.status = 'pendente') AS oferta_expira_em
  FROM pedidos p
  JOIN usuarios uc ON uc.id = p.cliente_id
  LEFT JOIN usuarios up ON up.id = p.profissional_id`;

export async function obterPedido({ db, usuario }, id) {
  const p = await db.prepare(`${SQL_PEDIDO} WHERE p.id = ?`).bind(id).first();
  // Quem não é parte do pedido recebe "não encontrado" (não revela que o pedido existe).
  if (!p || (p.cliente_id !== usuario.id && p.profissional_id !== usuario.id)) {
    throw new HttpError(404, 'Pedido não encontrado.', 'nao_encontrado');
  }
  const eventos = await db.prepare('SELECT tipo, detalhe, criado_em FROM eventos WHERE pedido_id = ? ORDER BY id').bind(id).all();
  const visao = p.cliente_id === usuario.id ? visaoPedidoCliente(p) : visaoPedidoProfissional(p);
  return { pedido: visao, eventos: visaoEventos(eventos.results) };
}

export async function aceitarOferta(ctx, ofertaId) {
  const { db, cfg, usuario, agora } = ctx;
  const o = await db
    .prepare(
      `SELECT o.*, p.modo, p.inicio_agendado, p.status AS pedido_status, pr.intervalo_min
       FROM ofertas o JOIN pedidos p ON p.id = o.pedido_id
       LEFT JOIN profissionais pr ON pr.usuario_id = o.profissional_id
       WHERE o.id = ?`,
    )
    .bind(ofertaId)
    .first();
  if (!o || o.profissional_id !== usuario.id) throw new HttpError(404, 'Oferta não encontrada.', 'nao_encontrado');
  if (o.status !== 'pendente') throw new HttpError(409, 'Esta solicitação não está mais disponível.', 'oferta_indisponivel');
  if (o.expira_em <= agora) {
    await expirarOferta(db, o.id, agora);
    await despachar(db, cfg, o.pedido_id, agora);
    throw new HttpError(409, 'O prazo para responder terminou e o pedido seguiu para outro profissional.', 'oferta_expirada');
  }

  const intervalo = o.intervalo_min ?? 30;
  const inicio = o.modo === 'imediato' ? agora : o.inicio_agendado;
  const fim = inicio + (o.duracao_min + intervalo) * 60000;

  if (o.modo === 'imediato') {
    const ocupado = await db
      .prepare(
        `SELECT 1 FROM pedidos WHERE profissional_id = ? AND modo = 'imediato'
           AND status IN ('aceito', 'a_caminho', 'chegou', 'em_andamento') LIMIT 1`,
      )
      .bind(usuario.id)
      .first();
    if (ocupado) {
      await encerrarOferta(db, o.id, usuario.id, 'conflito', 'oferta_recusada', 'Profissional ocupado', agora);
      await despachar(db, cfg, o.pedido_id, agora);
      throw new HttpError(409, 'Você já tem um atendimento imediato em andamento. Conclua antes de aceitar outro.', 'ocupado');
    }
  }

  const r = await db.batch([
    db
      .prepare(
        `INSERT INTO reservas (pedido_id, profissional_id, inicio, fim, ativa)
         SELECT o.pedido_id, o.profissional_id, ?, ?, 1
         FROM ofertas o JOIN pedidos p ON p.id = o.pedido_id
         WHERE o.id = ? AND o.status = 'pendente' AND o.expira_em > ? AND p.status = 'buscando'
           AND NOT EXISTS (SELECT 1 FROM reservas r JOIN pedidos rp ON rp.id = r.pedido_id
                           WHERE r.profissional_id = o.profissional_id AND r.ativa = 1 AND r.inicio < ? AND r.fim > ?
                             AND (p.modo = 'agendado' OR rp.status <> 'concluido'))`,
      )
      .bind(inicio, fim, ofertaId, agora, fim, inicio),
    db
      .prepare(
        `UPDATE ofertas SET status = 'aceita', respondida_em = ?
         WHERE id = ? AND status = 'pendente'
           AND EXISTS (SELECT 1 FROM reservas WHERE pedido_id = ? AND profissional_id = ? AND ativa = 1)`,
      )
      .bind(agora, ofertaId, o.pedido_id, usuario.id),
    db
      .prepare(
        `UPDATE pedidos SET status = 'aceito', profissional_id = ?, servico_id = ?, servico_titulo = ?,
           preco_inicial_centavos = ?, duracao_min = ?, aceito_em = ?, atualizado_em = ?, versao = versao + 1
         WHERE id = ? AND status = 'buscando' AND EXISTS (SELECT 1 FROM ofertas WHERE id = ? AND status = 'aceita')`,
      )
      .bind(usuario.id, o.servico_id, o.servico_titulo, o.preco_inicial_centavos, o.duracao_min, agora, agora, o.pedido_id, ofertaId),
    db
      .prepare(
        `INSERT INTO eventos (pedido_id, ator_id, tipo, detalhe, criado_em)
         SELECT ?, ?, 'aceito', '', ? WHERE EXISTS (SELECT 1 FROM ofertas WHERE id = ? AND status = 'aceita')`,
      )
      .bind(o.pedido_id, usuario.id, agora, ofertaId),
  ]);

  if (r[0].meta.changes !== 1) {
    const atual = await db
      .prepare('SELECT o.status, o.expira_em, p.status AS pedido_status FROM ofertas o JOIN pedidos p ON p.id = o.pedido_id WHERE o.id = ?')
      .bind(ofertaId)
      .first();
    if (atual && atual.status === 'pendente' && atual.expira_em > agora && atual.pedido_status === 'buscando') {
      await encerrarOferta(db, ofertaId, usuario.id, 'conflito', 'oferta_recusada', 'Conflito de agenda', agora);
      await despachar(db, cfg, o.pedido_id, agora);
      throw new HttpError(409, 'Esse horário conflita com outro atendimento da sua agenda.', 'conflito_agenda');
    }
    throw new HttpError(409, 'Esta solicitação não está mais disponível.', 'oferta_indisponivel');
  }
  return obterPedido(ctx, o.pedido_id);
}

export async function recusarOferta(ctx, ofertaId) {
  const { db, cfg, usuario, agora } = ctx;
  const o = await db.prepare('SELECT id, pedido_id, profissional_id FROM ofertas WHERE id = ?').bind(ofertaId).first();
  if (!o || o.profissional_id !== usuario.id) throw new HttpError(404, 'Oferta não encontrada.', 'nao_encontrado');
  const ok = await encerrarOferta(db, ofertaId, usuario.id, 'recusada', 'oferta_recusada', '', agora);
  if (!ok) throw new HttpError(409, 'Esta solicitação não está mais disponível.', 'oferta_indisponivel');
  await despachar(db, cfg, o.pedido_id, agora);
  return { ok: true };
}

export async function cancelarPedido(ctx, id, corpo) {
  const { db, usuario, agora } = ctx;
  const motivo = texto(corpo.motivo, 'motivo', { max: 200 });
  const p = await db.prepare('SELECT id, cliente_id, profissional_id, status FROM pedidos WHERE id = ?').bind(id).first();
  if (!p || (p.cliente_id !== usuario.id && p.profissional_id !== usuario.id)) {
    throw new HttpError(404, 'Pedido não encontrado.', 'nao_encontrado');
  }
  const papel = p.cliente_id === usuario.id ? 'cliente' : 'profissional';
  const permitidos = papel === 'cliente' ? ['buscando', 'aceito', 'a_caminho', 'chegou'] : ['aceito', 'a_caminho', 'chegou'];
  if (!permitidos.includes(p.status)) {
    throw new HttpError(409, 'Não é possível cancelar nesta etapa do atendimento.', 'etapa_invalida');
  }
  const dono = papel === 'cliente' ? 'cliente_id' : 'profissional_id';
  const confirmado = `EXISTS (SELECT 1 FROM pedidos WHERE id = ? AND status = 'cancelado' AND cancelado_em = ?)`;
  const r = await db.batch([
    db
      .prepare(
        `UPDATE pedidos SET status = 'cancelado', cancelado_por = ?, motivo_cancelamento = ?, cancelado_em = ?,
           atualizado_em = ?, versao = versao + 1
         WHERE id = ? AND ${dono} = ? AND status IN (${marcadores(permitidos.length)})`,
      )
      .bind(papel, motivo, agora, agora, id, usuario.id, ...permitidos),
    db
      .prepare(`UPDATE ofertas SET status = 'cancelada', respondida_em = ? WHERE pedido_id = ? AND status = 'pendente' AND ${confirmado}`)
      .bind(agora, id, id, agora),
    db.prepare(`UPDATE reservas SET ativa = 0 WHERE pedido_id = ? AND ativa = 1 AND ${confirmado}`).bind(id, id, agora),
    db
      .prepare(`INSERT INTO eventos (pedido_id, ator_id, tipo, detalhe, criado_em) SELECT ?, ?, 'cancelado', ?, ? WHERE ${confirmado}`)
      .bind(id, usuario.id, `Cancelado pelo ${papel}${motivo ? `: ${motivo}` : ''}`, agora, id, agora),
  ]);
  if (r[0].meta.changes !== 1) throw new HttpError(409, 'O pedido mudou de etapa. Atualize a tela.', 'etapa_invalida');
  return obterPedido(ctx, id);
}

export async function avancarEtapa(ctx, id, corpo) {
  const { db, usuario, agora } = ctx;
  const etapa = umDe(corpo.etapa, 'etapa', ETAPAS.slice(1));
  const alvo = ETAPAS.indexOf(etapa);
  const p = await db
    .prepare('SELECT p.id, p.profissional_id, p.status, pr.intervalo_min FROM pedidos p LEFT JOIN profissionais pr ON pr.usuario_id = p.profissional_id WHERE p.id = ?')
    .bind(id)
    .first();
  if (!p || p.profissional_id !== usuario.id) throw new HttpError(404, 'Pedido não encontrado.', 'nao_encontrado');
  const atual = ETAPAS.indexOf(p.status);
  if (atual < 0 || atual >= alvo) throw new HttpError(409, 'Etapa inválida para a situação atual do pedido.', 'etapa_invalida');

  const anteriores = ETAPAS.slice(0, alvo);
  const coluna = `${etapa}_em`; // vem da lista fixa ETAPAS
  const confirmado = `EXISTS (SELECT 1 FROM pedidos WHERE id = ? AND status = ? AND ${coluna} = ?)`;
  const lote = [
    db
      .prepare(
        `UPDATE pedidos SET status = ?, ${coluna} = ?, atualizado_em = ?, versao = versao + 1
         WHERE id = ? AND profissional_id = ? AND status IN (${marcadores(anteriores.length)})`,
      )
      .bind(etapa, agora, agora, id, usuario.id, ...anteriores),
    db
      .prepare(`INSERT INTO eventos (pedido_id, ator_id, tipo, detalhe, criado_em) SELECT ?, ?, ?, ?, ? WHERE ${confirmado}`)
      .bind(id, usuario.id, etapa, NOMES_ETAPAS[etapa], agora, id, etapa, agora),
  ];
  if (etapa === 'concluido') {
    // Terminou antes do previsto: libera o resto do bloco na agenda.
    const novoFim = agora + (p.intervalo_min ?? 30) * 60000;
    lote.push(
      db
        .prepare(`UPDATE reservas SET fim = MAX(inicio + 60000, ?) WHERE pedido_id = ? AND ativa = 1 AND fim > ? AND ${confirmado}`)
        .bind(novoFim, id, novoFim, id, etapa, agora),
    );
  }
  const r = await db.batch(lote);
  if (r[0].meta.changes !== 1) throw new HttpError(409, 'O pedido mudou de etapa. Atualize a tela.', 'etapa_invalida');
  return obterPedido(ctx, id);
}

// ---------------------------------------------------------------- estado (consultado a cada 5 s)

export async function obterEstado(ctx) {
  const { db, cfg, usuario, agora } = ctx;
  const pro = await obterPro(db, usuario.id);
  let onlineExpirou = false;
  if (pro && pro.online) {
    if (pro.ultimo_sinal && pro.ultimo_sinal < agora - cfg.onlineExpiraMs) {
      await db.prepare('UPDATE profissionais SET online = 0, atualizado_em = ? WHERE usuario_id = ? AND online = 1').bind(agora, usuario.id).run();
      pro.online = 0;
      onlineExpirou = true;
    } else if (!pro.ultimo_sinal || pro.ultimo_sinal < agora - 3000) {
      // O próprio pedido de estado funciona como sinal de "aplicativo aberto".
      await db.prepare('UPDATE profissionais SET ultimo_sinal = ? WHERE usuario_id = ? AND online = 1').bind(agora, usuario.id).run();
      pro.ultimo_sinal = agora;
    }
  }
  // Depois do sinal: quem acabou de voltar já entra na fila desta rodada.
  await processarVencidas(db, cfg, agora);

  const recente = agora - 30 * 60000;
  const [oferta, pedidos, atendimentos] = await Promise.all([
    pro
      ? db
          .prepare(
            `SELECT o.*, p.categoria, p.modo, p.inicio_agendado, p.bairro, p.lat, p.lng, p.observacoes, u.nome AS cliente_nome
             FROM ofertas o JOIN pedidos p ON p.id = o.pedido_id JOIN usuarios u ON u.id = p.cliente_id
             WHERE o.profissional_id = ? AND o.status = 'pendente' AND o.expira_em > ?`,
          )
          .bind(usuario.id, agora)
          .first()
      : Promise.resolve(null),
    db
      .prepare(
        `${SQL_PEDIDO} WHERE p.cliente_id = ?
           AND (p.status IN ('buscando', 'aceito', 'a_caminho', 'chegou', 'em_andamento') OR p.atualizado_em > ?)
         ORDER BY p.criado_em DESC LIMIT 10`,
      )
      .bind(usuario.id, recente)
      .all(),
    db
      .prepare(
        `${SQL_PEDIDO} WHERE p.profissional_id = ?
           AND (p.status IN ('aceito', 'a_caminho', 'chegou', 'em_andamento') OR p.atualizado_em > ?)
         ORDER BY COALESCE(p.inicio_agendado, p.aceito_em) ASC LIMIT 20`,
      )
      .bind(usuario.id, recente)
      .all(),
  ]);

  return {
    agora,
    usuario: visaoUsuario(usuario),
    profissional: visaoProfissional(pro, cfg, agora),
    online_expirou: onlineExpirou,
    oferta: oferta ? visaoOferta(oferta, cfg) : null,
    pedidos: pedidos.results.map(visaoPedidoCliente),
    atendimentos: atendimentos.results.map(visaoPedidoProfissional),
  };
}

export async function obterHistorico({ db, usuario }) {
  const [comoCliente, comoPro, ofertas] = await Promise.all([
    db.prepare(`${SQL_PEDIDO} WHERE p.cliente_id = ? ORDER BY p.criado_em DESC LIMIT 100`).bind(usuario.id).all(),
    db.prepare(`${SQL_PEDIDO} WHERE p.profissional_id = ? ORDER BY p.criado_em DESC LIMIT 100`).bind(usuario.id).all(),
    db
      .prepare(
        `SELECT o.id, o.status, o.criada_em, o.respondida_em, o.servico_titulo, o.preco_inicial_centavos, o.distancia_m,
           p.categoria, p.bairro, p.modo, p.inicio_agendado
         FROM ofertas o JOIN pedidos p ON p.id = o.pedido_id
         WHERE o.profissional_id = ? ORDER BY o.criada_em DESC LIMIT 100`,
      )
      .bind(usuario.id)
      .all(),
  ]);
  return {
    como_cliente: comoCliente.results.map(visaoPedidoCliente),
    como_profissional: comoPro.results.map(visaoPedidoProfissional),
    ofertas_recebidas: ofertas.results,
  };
}
