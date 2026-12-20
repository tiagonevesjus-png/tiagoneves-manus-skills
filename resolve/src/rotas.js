import { HttpError, json, lerCorpo } from './http.js';
import { identificar, modoDevPermitido } from './auth.js';
import { config, VERSAO } from './config.js';
import * as d from './dominio.js';

const rotas = [];

function rota(metodo, padrao, fn, { corpo = false } = {}) {
  const chaves = [];
  const re = new RegExp(
    `^${padrao.replace(/:(\w+)/g, (_, k) => {
      chaves.push(k);
      return '([A-Za-z0-9_-]{1,64})';
    })}$`,
  );
  rotas.push({ metodo, re, chaves, fn, corpo });
}

// Perfil
rota('GET', '/api/eu', (c) => d.obterEu(c));
rota('PUT', '/api/eu', (c, p, b) => d.atualizarEu(c, b), { corpo: true });

// Profissional
rota('GET', '/api/profissional', (c) => d.obterPainelPro(c));
rota('PUT', '/api/profissional', (c, p, b) => d.configurarPro(c, b), { corpo: true });
rota('POST', '/api/profissional/online', (c, p, b) => d.definirOnline(c, b), { corpo: true });
rota('POST', '/api/servicos', (c, p, b) => d.criarServico(c, b), { corpo: true });
rota('PUT', '/api/servicos/:id', (c, p, b) => d.atualizarServico(c, p.id, b), { corpo: true });
rota('DELETE', '/api/servicos/:id', (c, p) => d.removerServico(c, p.id));
rota('PUT', '/api/disponibilidade', (c, p, b) => d.salvarDisponibilidade(c, b), { corpo: true });

// Cliente
rota('GET', '/api/profissionais', (c, p, b, url) => d.buscarProfissionais(c, url.searchParams));
rota('GET', '/api/horarios', (c, p, b, url) => d.horariosDisponiveis(c, url.searchParams));
rota('POST', '/api/pedidos', (c, p, b) => d.criarPedido(c, b), { corpo: true });
rota('GET', '/api/pedidos/:id', (c, p) => d.obterPedido(c, p.id));
rota('POST', '/api/pedidos/:id/cancelar', (c, p, b) => d.cancelarPedido(c, p.id, b), { corpo: true });
rota('POST', '/api/pedidos/:id/etapa', (c, p, b) => d.avancarEtapa(c, p.id, b), { corpo: true });

// Ofertas (profissional)
rota('POST', '/api/ofertas/:id/aceitar', (c, p) => d.aceitarOferta(c, p.id));
rota('POST', '/api/ofertas/:id/recusar', (c, p) => d.recusarOferta(c, p.id));

// Acompanhamento e histórico
rota('GET', '/api/estado', (c) => d.obterEstado(c));
rota('GET', '/api/historico', (c) => d.obterHistorico(c));

const EMAIL_DEV = /^[a-z0-9._+-]{1,64}@[a-z0-9.-]{1,64}\.[a-z]{2,}$/;

async function rotasPublicas(request, env, url) {
  if (url.pathname === '/api/saude' && request.method === 'GET') {
    return json({ ok: true, versao: VERSAO });
  }
  // Login de teste: só existe em localhost com DEV_AUTH=1.
  if (url.pathname === '/api/dev/entrar' && request.method === 'POST' && modoDevPermitido(request, env)) {
    const corpo = await lerCorpo(request);
    const email = String(corpo.email || '').trim().toLowerCase();
    if (!EMAIL_DEV.test(email)) throw new HttpError(400, 'E-mail de teste inválido.', 'validacao');
    return json({ ok: true }, 200, {
      'Set-Cookie': `dev_email=${encodeURIComponent(email)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
    });
  }
  if (url.pathname === '/api/dev/sair' && request.method === 'POST' && modoDevPermitido(request, env)) {
    return json({ ok: true }, 200, { 'Set-Cookie': 'dev_email=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
  }
  return null;
}

export async function tratarApi(request, env, url) {
  // Bloqueia envio de formulário a partir de outro site.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    const origem = request.headers.get('Origin');
    if (origem && origem !== url.origin) throw new HttpError(403, 'Origem não permitida.', 'origem');
  }
  const publica = await rotasPublicas(request, env, url);
  if (publica) return publica;

  const r = rotas.find((x) => x.metodo === request.method && x.re.test(url.pathname));
  if (!r) {
    const existe = rotas.some((x) => x.re.test(url.pathname));
    throw new HttpError(existe ? 405 : 404, existe ? 'Método não permitido.' : 'Rota não encontrada.', existe ? 'metodo' : 'nao_encontrado');
  }

  const identidade = await identificar(request, env);
  const agora = Date.now();
  const usuario = await d.garantirUsuario(env.DB, identidade.email, agora);
  const ctx = { db: env.DB, cfg: config(env), usuario, agora };

  const m = url.pathname.match(r.re);
  const params = {};
  r.chaves.forEach((k, i) => {
    params[k] = m[i + 1];
  });
  const corpo = r.corpo ? await lerCorpo(request) : null;
  const resultado = await r.fn(ctx, params, corpo, url);
  return json(resultado);
}
