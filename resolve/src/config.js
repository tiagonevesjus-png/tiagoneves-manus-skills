// Parâmetros do piloto. Todos podem ser ajustados por variável de ambiente.
export const VERSAO = '3.0.0';

function numero(valor, padrao, min, max) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return padrao;
  return Math.min(max, Math.max(min, n));
}

export function config(env = {}) {
  return {
    // Prazo para o profissional aceitar ou recusar.
    ofertaMs: numero(env.OFERTA_SEGUNDOS, 60, 2, 600) * 1000,
    // Sem sinal do aplicativo nesse intervalo, o profissional deixa de receber chamados.
    sinalMs: numero(env.SINAL_SEGUNDOS, 30, 3, 300) * 1000,
    // Sem sinal por esse tempo, o status volta para offline.
    onlineExpiraMs: numero(env.ONLINE_EXPIRA_MINUTOS, 10, 1, 240) * 60000,
    maxTentativas: numero(env.MAX_TENTATIVAS, 5, 1, 20),
    antecedenciaMin: numero(env.ANTECEDENCIA_MINUTOS, 60, 0, 1440),
    horizonteDias: numero(env.HORIZONTE_DIAS, 30, 1, 120),
    passoHorarioMin: 30,
    pollMs: 5000,
    // Validade da sessão em cada aparelho, contada a partir da entrada com o código.
    sessaoMs: numero(env.SESSAO_DIAS, 90, 1, 365) * 86400000,
    // Tentativas com código errado (por IP) dentro da janela; ao atingir, bloqueia pelo mesmo tempo.
    loginMaxFalhas: numero(env.LOGIN_MAX_FALHAS, 10, 3, 100),
    loginBloqueioMs: numero(env.LOGIN_BLOQUEIO_MINUTOS, 15, 1, 1440) * 60000,
  };
}
