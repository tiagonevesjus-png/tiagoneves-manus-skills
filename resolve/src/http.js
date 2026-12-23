export class HttpError extends Error {
  constructor(status, mensagem, codigo = 'erro', extra = undefined) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
    this.extra = extra;
  }
}

export function json(dados, status = 200, cabecalhos = {}) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...cabecalhos,
    },
  });
}

export function respostaErro(erro) {
  if (erro instanceof HttpError) {
    return json({ erro: { codigo: erro.codigo, mensagem: erro.message, ...(erro.extra || {}) } }, erro.status);
  }
  console.error('Erro inesperado', erro && erro.stack ? erro.stack : erro);
  return json({ erro: { codigo: 'interno', mensagem: 'Erro inesperado no servidor. Tente de novo.' } }, 500);
}

export async function lerCorpo(request) {
  const tipo = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!tipo.startsWith('application/json')) {
    throw new HttpError(415, 'Envie os dados em formato JSON.', 'tipo_conteudo');
  }
  const texto = await request.text();
  if (texto.length > 20000) throw new HttpError(413, 'Dados grandes demais.', 'tamanho');
  if (!texto.trim()) return {};
  let valor;
  try {
    valor = JSON.parse(texto);
  } catch {
    throw new HttpError(400, 'JSON inválido.', 'json');
  }
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
    throw new HttpError(400, 'JSON inválido.', 'json');
  }
  return valor;
}

export function lerCookie(request, nome) {
  const cabecalho = request.headers.get('Cookie') || '';
  for (const parte of cabecalho.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() === nome) {
      try {
        return decodeURIComponent(parte.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}
