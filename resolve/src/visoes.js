// O que cada participante pode ver. Regra central do piloto:
// endereço completo, coordenadas exatas e telefone só aparecem para a outra parte
// enquanto o atendimento está ativo (do aceite até a conclusão). Antes do aceite,
// o profissional vê bairro, distância e localização aproximada (cerca de 1 km).

import { aproximar } from './geo.js';
import { primeiroNome, nomeCurto } from './util.js';
import { ETAPAS_ATIVAS } from './despacho.js';

const DATAS = ['criado_em', 'atualizado_em', 'aceito_em', 'a_caminho_em', 'chegou_em', 'em_andamento_em', 'concluido_em', 'cancelado_em', 'encerrado_busca_em'];

function comum(p) {
  const v = {
    id: p.id,
    categoria: p.categoria,
    modo: p.modo,
    inicio_agendado: p.inicio_agendado,
    status: p.status,
    bairro: p.bairro,
    observacoes: p.observacoes,
    cancelado_por: p.cancelado_por,
    motivo_cancelamento: p.motivo_cancelamento,
    servico: p.servico_id
      ? { titulo: p.servico_titulo, preco_inicial_centavos: p.preco_inicial_centavos, duracao_min: p.duracao_min }
      : null,
  };
  for (const d of DATAS) v[d] = p[d] ?? null;
  return v;
}

export function visaoPedidoCliente(p) {
  const ativo = ETAPAS_ATIVAS.includes(p.status);
  return {
    ...comum(p),
    papel: 'cliente',
    endereco: p.endereco,
    referencia: p.referencia,
    lat: p.lat,
    lng: p.lng,
    raio_km: p.raio_km,
    preco_max_centavos: p.preco_max_centavos,
    encaminhar: !!p.encaminhar,
    tentativas: p.tentativas,
    max_tentativas: p.encaminhar ? p.max_tentativas : 1,
    escolheu_profissional: !!p.profissional_escolhido_id,
    oferta_expira_em: p.status === 'buscando' ? p.oferta_expira_em ?? null : null,
    profissional: p.profissional_id
      ? { nome: nomeCurto(p.profissional_nome), telefone: ativo ? p.profissional_telefone || null : null }
      : null,
  };
}

export function visaoPedidoProfissional(p) {
  const ativo = ETAPAS_ATIVAS.includes(p.status);
  return {
    ...comum(p),
    papel: 'profissional',
    endereco: ativo ? p.endereco : null,
    referencia: ativo ? p.referencia : null,
    lat: ativo ? p.lat : aproximar(p.lat),
    lng: ativo ? p.lng : aproximar(p.lng),
    localizacao_exata: ativo,
    cliente: { nome: primeiroNome(p.cliente_nome), telefone: ativo ? p.cliente_telefone || null : null },
  };
}

export function visaoOferta(o, cfg) {
  return {
    id: o.id,
    pedido_id: o.pedido_id,
    categoria: o.categoria,
    modo: o.modo,
    inicio_agendado: o.inicio_agendado,
    servico: { titulo: o.servico_titulo, preco_inicial_centavos: o.preco_inicial_centavos, duracao_min: o.duracao_min },
    distancia_m: o.distancia_m,
    bairro: o.bairro,
    lat: aproximar(o.lat),
    lng: aproximar(o.lng),
    observacoes: o.observacoes,
    cliente: { nome: primeiroNome(o.cliente_nome) },
    criada_em: o.criada_em,
    expira_em: o.expira_em,
    prazo_ms: cfg.ofertaMs,
  };
}

export function visaoUsuario(u) {
  return { id: u.id, nome: u.nome, telefone: u.telefone, admin: !!u.admin, criado_em: u.criado_em };
}

export function visaoProfissional(p, cfg, agora) {
  if (!p) return null;
  const sinalValido = !!p.online && !!p.ultimo_sinal && p.ultimo_sinal >= agora - cfg.sinalMs;
  return {
    ativo: !!p.ativo,
    online: !!p.online,
    recebendo: !!p.ativo && sinalValido,
    online_desde: p.online_desde,
    lat: p.lat,
    lng: p.lng,
    fuso: p.fuso,
    intervalo_min: p.intervalo_min,
  };
}

// Linha do tempo sem identificar quem recusou ou deixou expirar.
export function visaoEventos(eventos) {
  return eventos.map((e) => ({ tipo: e.tipo, detalhe: e.tipo === 'cancelado' ? e.detalhe : publicoDetalhe(e), criado_em: e.criado_em }));
}

function publicoDetalhe(e) {
  if (e.tipo === 'oferta_enviada' || e.tipo === 'sem_profissional') return e.detalhe;
  return '';
}
