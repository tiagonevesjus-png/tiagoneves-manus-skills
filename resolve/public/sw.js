// Service worker do Resolve: guarda a interface para abrir sem internet.
// Dados (rotas /api) nunca passam pelo cache: vão sempre à rede, então sem conexão
// nenhuma contratação é enviada. Os blocos do mapa (OpenStreetMap) também não são
// guardados, conforme a política de uso do OSM.
const VERSAO = 'resolve-3.0.0-3';
// A página inicial fica guardada como "/": o servidor redireciona /index.html para "/",
// e resposta que passou por redirecionamento não pode abrir a página sem internet.
const ARQUIVOS = [
  '/',
  '/manifest.webmanifest',
  '/css/app.css',
  '/js/main.js',
  '/js/api.js',
  '/js/armazenamento.js',
  '/js/categorias.js',
  '/js/componentes.js',
  '/js/mapa.js',
  '/js/oferta.js',
  '/js/util.js',
  '/js/telas/acesso.js',
  '/js/telas/acompanhar.js',
  '/js/telas/contratar.js',
  '/js/telas/entrar.js',
  '/js/telas/pedidos.js',
  '/js/telas/perfil.js',
  '/js/telas/trabalhar.js',
  '/vendor/preact-htm.js',
  '/vendor/leaflet/leaflet.js',
  '/vendor/leaflet/leaflet.css',
  '/icons/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

// Cópia sem a marca de redirecionamento (o navegador recusa esse tipo de resposta numa navegação).
async function copiaLimpa(resposta) {
  if (!resposta.redirected) return resposta;
  const corpo = await resposta.blob();
  return new Response(corpo, { status: resposta.status, statusText: resposta.statusText, headers: resposta.headers });
}

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(VERSAO).then((cache) =>
      Promise.all(
        ARQUIVOS.map(async (url) => {
          const r = await fetch(url, { cache: 'reload' });
          if (!r.ok) throw new Error(`Não foi possível guardar ${url} (${r.status})`);
          await cache.put(url, await copiaLimpa(r));
        }),
      ),
    ),
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((chaves) => Promise.all(chaves.filter((c) => c !== VERSAO).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (evento) => {
  if (evento.data === 'pular-espera') self.skipWaiting();
});

async function guardar(requisicao, resposta) {
  if (resposta && resposta.ok && resposta.type === 'basic') {
    const cache = await caches.open(VERSAO);
    await cache.put(requisicao, await copiaLimpa(resposta.clone()));
  }
  return resposta;
}

self.addEventListener('fetch', (evento) => {
  const req = evento.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // mapa e links externos: rede
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/cdn-cgi/')) return; // dados e caminhos da Cloudflare: rede

  if (req.mode === 'navigate') {
    // Rede primeiro; sem rede, a interface guardada.
    evento.respondWith(
      fetch(req)
        .then((r) => (r.ok && r.type === 'basic' ? guardar('/', r) : r))
        .catch(async () => {
          const guardada = await caches.match('/');
          return guardada ? copiaLimpa(guardada) : Response.error();
        }),
    );
    return;
  }

  // Arquivos da interface: responde com o guardado e atualiza em segundo plano.
  evento.respondWith(
    caches.match(req).then((guardado) => {
      const rede = fetch(req)
        .then((r) => guardar(req, r))
        .catch(() => guardado || Response.error());
      if (guardado) {
        evento.waitUntil(rede.catch(() => {}));
        return guardado;
      }
      return rede;
    }),
  );
});
