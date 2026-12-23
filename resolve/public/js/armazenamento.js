// Cópia local (por conta) do que já foi carregado, para consulta sem internet.
// Os pedidos de demonstração ficam somente neste aparelho e nunca vão ao servidor.
let prefixo = 'resolve3:anon:';

export function definirConta(contaId) {
  prefixo = `resolve3:${contaId}:`;
}

export function ler(chave, padrao = null) {
  try {
    const v = localStorage.getItem(prefixo + chave);
    return v === null ? padrao : JSON.parse(v);
  } catch {
    return padrao;
  }
}

export function gravar(chave, valor) {
  try {
    localStorage.setItem(prefixo + chave, JSON.stringify(valor));
  } catch {
    /* armazenamento cheio ou bloqueado */
  }
}

export function apagarTudoDaConta() {
  const remover = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefixo)) remover.push(k);
  }
  remover.forEach((k) => localStorage.removeItem(k));
}

// Última conta usada neste aparelho (permite abrir sem conexão).
export function lembrarConta(contaId) {
  try {
    localStorage.setItem('resolve3:ultima_conta', contaId);
  } catch {
    /* ignorado */
  }
}

export function ultimaConta() {
  try {
    return localStorage.getItem('resolve3:ultima_conta');
  } catch {
    return null;
  }
}

export function esquecerConta() {
  try {
    localStorage.removeItem('resolve3:ultima_conta');
  } catch {
    /* ignorado */
  }
}
