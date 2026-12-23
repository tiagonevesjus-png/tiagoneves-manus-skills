// Entrega os arquivos de public/ embutidos no Worker (publicação), repetindo o que o binding
// ASSETS faz neste projeto: /index.html redireciona para "/", caminho desconhecido numa
// navegação recebe a página inicial (aplicativo de página única) e o ETag permite resposta 304.
//
// `arquivos` vem de src/gerado/publico.js: { "/caminho": { tipo, etag, texto | base64 } }.

const binarios = new WeakMap();

function corpo(arquivo) {
  if (typeof arquivo.texto === 'string') return arquivo.texto;
  let bytes = binarios.get(arquivo);
  if (!bytes) {
    const bin = atob(arquivo.base64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    binarios.set(arquivo, bytes);
  }
  return bytes;
}

function ehNavegacao(request) {
  return (
    request.headers.get('Sec-Fetch-Mode') === 'navigate' ||
    (request.headers.get('Accept') || '').includes('text/html')
  );
}

function texto(status, mensagem, extras = {}) {
  return new Response(mensagem, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...extras } });
}

export function servirEmbutido(request, arquivos) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return texto(405, 'Método não permitido.', { Allow: 'GET, HEAD' });
  }
  const url = new URL(request.url);
  if (url.pathname === '/index.html') {
    return new Response(null, { status: 307, headers: { Location: `/${url.search}` } });
  }
  let arquivo = arquivos[url.pathname === '/' ? '/index.html' : url.pathname];
  if (!arquivo) {
    if (!ehNavegacao(request)) return texto(404, 'Não encontrado.');
    arquivo = arquivos['/index.html'];
  }
  const headers = {
    'Content-Type': arquivo.tipo,
    ETag: arquivo.etag,
    'Cache-Control': 'public, max-age=0, must-revalidate',
  };
  const condicao = request.headers.get('If-None-Match');
  if (condicao && condicao.split(',').some((t) => t.trim() === arquivo.etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(request.method === 'HEAD' ? null : corpo(arquivo), { headers });
}
