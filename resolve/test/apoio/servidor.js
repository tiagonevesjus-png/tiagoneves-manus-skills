// Sobe um `wrangler dev` local com banco D1 novo (vazio) para os testes. A conta de
// administração é criada pelo mesmo script do primeiro acesso em produção (scripts/acesso.mjs).
// Com RESOLVE_MODO=embutido, o servidor roda como na publicação: src/producao.js, com os
// arquivos de public/ embutidos no Worker em vez do binding ASSETS.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gerarArquivosEmbutidos, gerarConfigProducao } from '../../scripts/producao.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function executar(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: RAIZ, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let saida = '';
    p.stdout.on('data', (d) => (saida += d));
    p.stderr.on('data', (d) => (saida += d));
    p.on('exit', (code) => (code === 0 ? resolve(saida) : reject(new Error(`${cmd} ${args.join(' ')} falhou:\n${saida}`))));
  });
}

export async function iniciarServidor({ porta, vars = {} }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'resolve-d1-'));
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' };
  const config = [];
  if (process.env.RESOLVE_MODO === 'embutido') {
    gerarArquivosEmbutidos();
    config.push('--config', gerarConfigProducao({ remoto: false }));
  }
  await executar('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', dir, ...config], env);
  const saida = await executar(
    'node',
    ['scripts/acesso.mjs', '--local', '--persist-to', dir, '--admin', '--rotulo', 'Administração', '--json'],
    env,
  );
  const admin = JSON.parse(saida.trim().split('\n').pop());
  const args = [
    'wrangler', 'dev', ...config, '--port', String(porta), '--ip', '127.0.0.1', '--persist-to', dir,
    '--test-scheduled', '--show-interactive-dev-session=false',
  ];
  for (const [k, v] of Object.entries(vars)) args.push('--var', `${k}:${v}`);
  const proc = spawn('npx', args, { cwd: RAIZ, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${porta}`;
  const limite = Date.now() + 90000;
  for (;;) {
    try {
      const r = await fetch(`${base}/api/saude`);
      if (r.ok) break;
    } catch {
      /* ainda subindo */
    }
    if (Date.now() > limite) {
      try { process.kill(-proc.pid, 'SIGKILL'); } catch { /* já encerrado */ }
      throw new Error(`wrangler dev não respondeu:\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return {
    base,
    admin,
    log: () => log,
    // SQL direto no banco do teste (para simular dados antigos).
    async sql(comando) {
      const saida = await executar(
        'npx',
        ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', dir, '--json', '--command', comando],
        env,
      );
      // A saída mistura avisos do wrangler; o JSON começa na linha que tem só "[".
      return JSON.parse(saida.slice(saida.search(/^\[\s*$/m)))[0].results;
    },
    async parar() {
      try {
        process.kill(-proc.pid, 'SIGTERM');
      } catch {
        /* já encerrado */
      }
      await new Promise((r) => setTimeout(r, 500));
      try {
        process.kill(-proc.pid, 'SIGKILL');
      } catch {
        /* já encerrado */
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Entra com um código de acesso, como o app faz, e devolve um cliente com o cookie da sessão.
// `ip` simula o cabeçalho CF-Connecting-IP (o wrangler dev repassa o valor enviado).
export async function entrar(base, codigo, { ip } = {}) {
  const r = await tentarEntrar(base, codigo, { ip });
  if (r.status !== 200) throw new Error(`Não entrou (${r.status}): ${JSON.stringify(r.dados)}`);
  return cliente(base, r.cookie);
}

export async function tentarEntrar(base, codigo, { ip, origem = base } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (origem) headers.Origin = origem;
  if (ip) headers['CF-Connecting-IP'] = ip;
  const resp = await fetch(`${base}/api/entrar`, { method: 'POST', headers, body: JSON.stringify({ codigo }) });
  let dados = null;
  try {
    dados = await resp.json();
  } catch {
    /* sem corpo */
  }
  const setCookie = resp.headers.get('set-cookie') || '';
  return { status: resp.status, dados, setCookie, cookie: setCookie.split(';')[0] };
}

export function cliente(base, cookie) {
  async function chamar(metodo, caminho, corpo, extras = {}) {
    const headers = { Cookie: cookie, ...extras };
    if (corpo !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const resp = await fetch(base + caminho, {
      method: metodo,
      headers,
      body: corpo !== undefined ? (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) : undefined,
    });
    let dados = null;
    try {
      dados = await resp.json();
    } catch {
      /* sem corpo */
    }
    return { status: resp.status, dados, setCookie: resp.headers.get('set-cookie') || '' };
  }
  return {
    cookie,
    chamar,
    get: (c) => chamar('GET', c),
    post: (c, b = {}) => chamar('POST', c, b),
    put: (c, b = {}) => chamar('PUT', c, b),
    del: (c) => chamar('DELETE', c),
  };
}

export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
