import { HttpError, json, lerCorpo } from './http.js';
import { identificar, entrar, sair } from './auth.js';
import { config, VERSAO } from './config.js';
import * as d from './dominio.js';
import * as acessos from './acessos.js';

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

// Perfil e acesso
rota('GET', '/api/eu', (c) => d.obterEu(c));
rota('PUT', '/api/eu', (c, p, b) => d.atualizarEu(c, b), { corpo: true });
rota('POST', '/api/eu/codigo', (c) => acessos.novoCodigoProprio(c));

// Administração do piloto
rota('GET', '/api/admin/pessoas', (c) => acessos.listarPessoas(c));
rota('POST', '/api/admin/pessoas', (c, p, b) => acessos.convidar(c, b), { corpo: true });
rota('POST', '/api/admin/pessoas/:id/codigo', (c, p) => acessos.novoCodigoDe(c, p.id));
rota('POST', '/api/admin/pessoas/:id/revogar', (c, p) => acessos.revogar(c, p.id));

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

async function rotasPublicas(request, env, url) {
  if (url.pathname === '/api/saude' && request.method === 'GET') {
    return json({ ok: true, versao: VERSAO });
  }
  if (url.pathname === '/api/entrar' && request.method === 'POST') {
    return entrar(request, env, url, config(env), Date.now());
  }
  if (url.pathname === '/api/sair' && request.method === 'POST') {
    return sair(request, env, url);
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

  const agora = Date.now();
  const { usuario, sessaoId } = await identificar(request, env, url, agora);
  const ctx = { db: env.DB, cfg: config(env), usuario, sessaoId, agora };

  const m = url.pathname.match(r.re);
  const params = {};
  r.chaves.forEach((k, i) => {
    params[k] = m[i + 1];
  });
  const corpo = r.corpo ? await lerCorpo(request) : null;
  const resultado = await r.fn(ctx, params, corpo, url);
  return json(resultado);
}
