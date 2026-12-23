#!/usr/bin/env node
// Publica o Resolve na conta Cloudflare usada pelo wrangler (CLOUDFLARE_API_TOKEN e
// CLOUDFLARE_ACCOUNT_ID, ou `npx wrangler login`). Nada da conta é gravado no repositório:
// o banco é encontrado pelo nome (database_name do wrangler.jsonc).
//
//   npm run deploy                  embute os arquivos de public/ e publica o Worker
//   npm run deploy -- --migrar      aplica antes as migrações pendentes do banco
//   npm run db:migrar:remoto        só aplica as migrações

import { spawnSync } from 'node:child_process';
import { RAIZ, gerarArquivosEmbutidos, gerarConfigProducao } from './producao.mjs';

const opcoes = process.argv.slice(2);
const invalidas = opcoes.filter((o) => !['--migrar', '--so-migrar'].includes(o));
if (invalidas.length) {
  console.error(`Erro: opção desconhecida: ${invalidas.join(' ')}`);
  process.exit(1);
}
const soMigrar = opcoes.includes('--so-migrar');

function wrangler(args) {
  const r = spawnSync('npx', ['wrangler', ...args], {
    cwd: RAIZ,
    stdio: 'inherit',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) process.exit(r.status || 1);
}

let config;
try {
  config = gerarConfigProducao({ remoto: true });
} catch (erro) {
  console.error(`Erro: ${erro.message}`);
  process.exit(1);
}

if (soMigrar || opcoes.includes('--migrar')) {
  wrangler(['d1', 'migrations', 'apply', 'DB', '--remote', '--config', config]);
}
if (!soMigrar) {
  const n = gerarArquivosEmbutidos();
  console.log(`${n} arquivos de public/ embutidos no Worker.`);
  wrangler(['deploy', '--config', config]);
}
