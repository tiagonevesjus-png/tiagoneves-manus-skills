import { tratarApi } from './rotas.js';
import { respostaErro } from './http.js';
import { config } from './config.js';
import { processarVencidas } from './despacho.js';
import { limparAcessosVencidos } from './auth.js';
import { servirEmbutido } from './publico.js';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org",
  "connect-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

function comSeguranca(resposta, caminho) {
  const r = new Response(resposta.body, resposta);
  const h = r.headers;
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'geolocation=(self), camera=(), microphone=(), payment=()');
  h.set('X-Frame-Options', 'DENY');
  h.set('Content-Security-Policy', CSP);
  if (caminho === '/sw.js' || caminho === '/' || caminho.endsWith('.html') || caminho === '/manifest.webmanifest') {
    h.set('Cache-Control', 'no-cache');
  }
  return r;
}

// Monta o Worker. Sem `arquivos`, a interface vem do binding ASSETS (desenvolvimento e testes,
// src/index.js). Com `arquivos`, vem do próprio código (publicação, src/producao.js).
export function criarWorker({ arquivos } = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      let resposta;
      try {
        if (url.pathname.startsWith('/api/')) {
          resposta = await tratarApi(request, env, url);
        } else if (arquivos) {
          resposta = servirEmbutido(request, arquivos);
        } else {
          resposta = await env.ASSETS.fetch(request);
        }
      } catch (erro) {
        resposta = respostaErro(erro);
      }
      return comSeguranca(resposta, url.pathname);
    },

    // Cron de 1 em 1 minuto: expira ofertas e encaminha pedidos mesmo com os aparelhos fechados,
    // e apaga sessões vencidas e contagens antigas de tentativas de login (consultas por índice
    // ou em tabela pequena: custo desprezível no plano gratuito).
    async scheduled(evento, env, ctx) {
      const cfg = config(env);
      const agora = Date.now();
      ctx.waitUntil(processarVencidas(env.DB, cfg, agora, 100));
      ctx.waitUntil(limparAcessosVencidos(env.DB, cfg, agora));
    },
  };
}
