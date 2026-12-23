#!/usr/bin/env node
// Cria ou redefine códigos de acesso direto no banco, pelo wrangler. Serve para o primeiro
// acesso da administração e para recuperar o acesso se o código de administração se perder.
// Os demais convites são feitos dentro do app (Perfil > Pessoas do piloto).
//
//   npm run acesso -- --remoto --admin --rotulo "Administração" --url https://resolve.SEU-SUBDOMINIO.workers.dev
//   npm run acesso -- --remoto --listar
//   npm run acesso -- --remoto --redefinir ID_DA_PESSOA
//
// Use --local em vez de --remoto para o banco do `npm run dev`. Com --remoto, o banco é
// encontrado pelo nome na conta (o identificador não fica no repositório; veja producao.mjs).

import { spawnSync } from 'node:child_process';
import { gerarCodigo, formatarCodigo, hashCodigo } from '../src/codigos.js';
import { RAIZ, gerarConfigProducao } from './producao.mjs';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function falhar(msg) {
  console.error(`Erro: ${msg}`);
  process.exit(1);
}

function lerArgs(argv) {
  const a = { local: false, remoto: false, admin: false, listar: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--local') a.local = true;
    else if (x === '--remoto') a.remoto = true;
    else if (x === '--admin') a.admin = true;
    else if (x === '--listar') a.listar = true;
    else if (x === '--json') a.json = true;
    else if (['--rotulo', '--redefinir', '--url', '--persist-to'].includes(x)) {
      if (i + 1 >= argv.length) falhar(`falta o valor de ${x}.`);
      a[x.slice(2).replace('-', '_')] = argv[++i];
    } else falhar(`opção desconhecida: ${x}`);
  }
  if (a.local === a.remoto) falhar('informe --local ou --remoto.');
  return a;
}

let configRemota;
function configDoBancoRemoto() {
  if (!configRemota) {
    try {
      configRemota = gerarConfigProducao({ remoto: true });
    } catch (erro) {
      falhar(erro.message);
    }
  }
  return configRemota;
}

// Executa SQL no banco e devolve os resultados (saída --json do wrangler).
function executar(args, sql) {
  const cmd = ['wrangler', 'd1', 'execute', 'DB', args.remoto ? '--remote' : '--local', '--json', '--command', sql];
  if (args.remoto) cmd.push('--config', configDoBancoRemoto());
  if (args.persist_to) cmd.push('--persist-to', args.persist_to);
  const r = spawnSync('npx', cmd, {
    cwd: RAIZ,
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) falhar(`o wrangler não executou o comando.\n${r.stderr || r.stdout}`);
  // O JSON começa na linha que tem só "[" (antes dela podem vir avisos do wrangler).
  const inicio = r.stdout.search(/^\[\s*$/m);
  try {
    if (inicio < 0) throw new Error('sem JSON');
    return JSON.parse(r.stdout.slice(inicio));
  } catch {
    falhar(`resposta inesperada do wrangler:\n${r.stdout}`);
  }
}

const aspas = (s) => `'${String(s).replace(/'/g, "''")}'`;

function mostrarCodigo(args, dados, titulo) {
  if (args.json) {
    console.log(JSON.stringify(dados));
    return;
  }
  console.log(`\n${titulo}`);
  console.log(`  Código: ${dados.codigo}`);
  if (args.url) console.log(`  Link:   ${args.url.replace(/\/+$/, '')}/#/entrar/${dados.codigo}`);
  console.log('\nGuarde o código agora: ele não é gravado e não aparece de novo.');
  console.log('Depois de entrar, gere um código novo em Perfil > Acesso para que só você o conheça.\n');
}

const args = lerArgs(process.argv.slice(2));
const agora = Date.now();

if (args.listar) {
  const [r] = executar(
    args,
    'SELECT id, rotulo, nome, admin, revogado_em IS NULL AS ativo, ultimo_acesso FROM usuarios ORDER BY criado_em',
  );
  if (args.json) console.log(JSON.stringify(r.results));
  else if (!r.results.length) console.log('Nenhuma pessoa cadastrada.');
  else for (const p of r.results) console.log(`${p.id}  ${p.admin ? '[admin] ' : ''}${p.ativo ? '' : '[revogado] '}${p.nome || p.rotulo || '(sem nome)'}`);
} else if (args.redefinir) {
  if (!ID.test(args.redefinir)) falhar('ID inválido. Use --listar para ver os IDs.');
  const bruto = gerarCodigo();
  const hash = await hashCodigo(bruto);
  const [r] = executar(
    args,
    `UPDATE usuarios SET codigo_hash = ${aspas(hash)}, codigo_criado_em = ${agora}, revogado_em = NULL, atualizado_em = ${agora}
     WHERE id = ${aspas(args.redefinir)} RETURNING id`,
  );
  if (!r.results || r.results.length !== 1) falhar('pessoa não encontrada. Use --listar para ver os IDs.');
  executar(args, `DELETE FROM sessoes WHERE usuario_id = ${aspas(args.redefinir)}`);
  mostrarCodigo(args, { id: args.redefinir, codigo: formatarCodigo(bruto) }, 'Novo código gerado. Os aparelhos dessa pessoa foram desconectados.');
} else {
  const rotulo = String(args.rotulo || (args.admin ? 'Administração' : ''))
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  if (rotulo.length < 2 || rotulo.length > 60) falhar('informe --rotulo com 2 a 60 caracteres.');
  const id = crypto.randomUUID();
  const bruto = gerarCodigo();
  const hash = await hashCodigo(bruto);
  executar(
    args,
    `INSERT INTO usuarios (id, rotulo, admin, codigo_hash, codigo_criado_em, criado_em, atualizado_em)
     VALUES (${aspas(id)}, ${aspas(rotulo)}, ${args.admin ? 1 : 0}, ${aspas(hash)}, ${agora}, ${agora}, ${agora})`,
  );
  mostrarCodigo(args, { id, codigo: formatarCodigo(bruto) }, args.admin ? 'Acesso de administração criado.' : 'Acesso criado.');
}
