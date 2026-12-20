// Chamadas à API. Distingue falta de conexão, sessão expirada e erro de negócio.
export class ErroApi extends Error {
  constructor(codigo, mensagem, status, extra) {
    super(mensagem);
    this.codigo = codigo;
    this.status = status;
    this.extra = extra || {};
  }
}

function sinalizar(nome, detalhe) {
  window.dispatchEvent(new CustomEvent(nome, { detail: detalhe }));
}

export async function api(metodo, caminho, corpo) {
  let resp;
  try {
    resp = await fetch(caminho, {
      method: metodo,
      headers: corpo !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
      credentials: 'same-origin',
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch {
    sinalizar('resolve:conexao', false);
    throw new ErroApi('sem_conexao', 'Sem conexão com a internet. Tente de novo quando a conexão voltar.', 0);
  }
  sinalizar('resolve:conexao', true);
  // Login do Cloudflare Access expirado: o servidor responde com redirecionamento.
  if (resp.type === 'opaqueredirect' || resp.status === 0) {
    sinalizar('resolve:sessao', 'expirada');
    throw new ErroApi('sessao', 'Sua sessão expirou. Entre novamente.', 401);
  }
  const tipo = resp.headers.get('Content-Type') || '';
  if (!tipo.includes('application/json')) {
    if (resp.status === 401 || resp.status === 403) {
      sinalizar('resolve:sessao', 'expirada');
      throw new ErroApi('sessao', 'Sua sessão expirou. Entre novamente.', resp.status);
    }
    throw new ErroApi('resposta', 'Resposta inesperada do servidor.', resp.status);
  }
  const dados = await resp.json();
  if (!resp.ok) {
    const erro = (dados && dados.erro) || {};
    if (erro.codigo === 'sessao') sinalizar('resolve:sessao', 'expirada');
    if (erro.codigo === 'nao_autorizado') sinalizar('resolve:sessao', 'nao_autorizado');
    if (erro.codigo === 'login_dev') sinalizar('resolve:sessao', 'login_dev');
    throw new ErroApi(erro.codigo || 'erro', erro.mensagem || 'Algo deu errado.', resp.status, erro);
  }
  return dados;
}

export const get = (c) => api('GET', c);
export const post = (c, b = {}) => api('POST', c, b);
export const put = (c, b = {}) => api('PUT', c, b);
export const del = (c) => api('DELETE', c);
