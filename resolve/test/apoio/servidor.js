// Sobe um `wrangler dev` local com banco D1 novo (vazio) para os testes.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  await executar('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', dir], env);
  const args = [
    'wrangler', 'dev', '--port', String(porta), '--ip', '127.0.0.1', '--persist-to', dir,
    '--test-scheduled', '--show-interactive-dev-session=false', '--var', 'DEV_AUTH:1',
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
    log: () => log,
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

// Cliente HTTP que se identifica como `email` (modo de desenvolvimento).
export function conta(base, email) {
  async function chamar(metodo, caminho, corpo) {
    const headers = { 'X-Dev-Email': email };
    if (corpo !== undefined) headers['Content-Type'] = 'application/json';
    const resp = await fetch(base + caminho, {
      method: metodo,
      headers,
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });
    let dados = null;
    try {
      dados = await resp.json();
    } catch {
      /* sem corpo */
    }
    return { status: resp.status, dados };
  }
  return {
    email,
    get: (c) => chamar('GET', c),
    post: (c, b = {}) => chamar('POST', c, b),
    put: (c, b = {}) => chamar('PUT', c, b),
    del: (c) => chamar('DELETE', c),
  };
}

export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
