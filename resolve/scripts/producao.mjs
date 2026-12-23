// Monta o que a publicação precisa sem gravar nada da conta no repositório:
// - src/gerado/publico.js: os arquivos de public/ embutidos no Worker (veja src/producao.js);
// - wrangler.producao.jsonc: o wrangler.jsonc sem o binding ASSETS, com src/producao.js como
//   entrada e, na publicação, o identificador do banco encontrado pelo nome na conta.
// Os dois arquivos são gerados a cada uso e estão no .gitignore.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_PRODUCAO = path.join(RAIZ, 'wrangler.producao.jsonc');
const PUBLICO = path.join(RAIZ, 'public');
const ID_VAZIO = '00000000-0000-0000-0000-000000000000';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Extensão: [Content-Type, é texto]. Arquivo sem regra interrompe a geração, para nenhum
// arquivo novo sair com o tipo errado.
const TIPOS = {
  '.html': ['text/html; charset=utf-8', true],
  '.js': ['text/javascript; charset=utf-8', true],
  '.css': ['text/css; charset=utf-8', true],
  '.svg': ['image/svg+xml', true],
  '.webmanifest': ['application/manifest+json', true],
  '.json': ['application/json', true],
  '.png': ['image/png', false],
  '.ico': ['image/x-icon', false],
  '': ['text/plain; charset=utf-8', true], // licenças (LICENSE, LICENSE-htm...)
};

function listarArquivos(dir) {
  return readdirSync(dir, { recursive: true })
    .map((rel) => path.join(dir, rel))
    .filter((abs) => statSync(abs).isFile())
    .sort();
}

export function gerarArquivosEmbutidos(destino = path.join(RAIZ, 'src', 'gerado', 'publico.js')) {
  const linhas = [];
  for (const abs of listarArquivos(PUBLICO)) {
    const caminho = `/${path.relative(PUBLICO, abs).split(path.sep).join('/')}`;
    const regra = TIPOS[path.extname(abs).toLowerCase()];
    if (!regra) throw new Error(`arquivo sem tipo definido em scripts/producao.mjs: ${caminho}`);
    const bytes = readFileSync(abs);
    const etag = `"${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}"`;
    let entrada;
    if (regra[1]) {
      const texto = bytes.toString('utf8');
      if (!Buffer.from(texto, 'utf8').equals(bytes)) throw new Error(`arquivo de texto fora do UTF-8: ${caminho}`);
      entrada = { tipo: regra[0], etag, texto };
    } else {
      entrada = { tipo: regra[0], etag, base64: bytes.toString('base64') };
    }
    linhas.push(`  ${JSON.stringify(caminho)}: ${JSON.stringify(entrada)},`);
  }
  mkdirSync(path.dirname(destino), { recursive: true });
  writeFileSync(
    destino,
    `// Gerado por scripts/producao.mjs a partir de public/. Não editar nem versionar.\nexport const ARQUIVOS = {\n${linhas.join('\n')}\n};\n`,
  );
  return linhas.length;
}

function wrangler(args) {
  return spawnSync('npx', ['wrangler', ...args], {
    cwd: RAIZ,
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
    shell: process.platform === 'win32',
  });
}

// Identificador do banco na conta, pelo nome. RESOLVE_D1_ID, se definido, tem precedência.
export function idDoBancoRemoto(nome) {
  const fixo = process.env.RESOLVE_D1_ID;
  if (fixo) {
    if (!UUID.test(fixo)) throw new Error('RESOLVE_D1_ID não é um identificador de banco D1 válido.');
    return fixo;
  }
  const r = wrangler(['d1', 'list', '--json']);
  if (r.status !== 0) throw new Error(`o wrangler não listou os bancos D1 da conta.\n${r.stderr || r.stdout}`);
  // Antes do JSON podem vir avisos do wrangler; a lista começa na primeira linha com "[".
  const inicio = r.stdout.search(/^\[/m);
  let lista;
  try {
    lista = JSON.parse(r.stdout.slice(inicio));
  } catch {
    throw new Error(`resposta inesperada do wrangler ao listar os bancos:\n${r.stdout}`);
  }
  const achados = lista.filter((b) => b.name === nome);
  if (achados.length !== 1) {
    throw new Error(`banco D1 "${nome}" não encontrado na conta. Crie com: npx wrangler d1 create ${nome}`);
  }
  return achados[0].uuid;
}

export function gerarConfigProducao({ remoto }) {
  let texto = readFileSync(path.join(RAIZ, 'wrangler.jsonc'), 'utf8');
  const trocar = (padrao, novo, descricao) => {
    const n = (texto.match(padrao) || []).length;
    if (n !== 1) throw new Error(`wrangler.jsonc: esperava 1 ocorrência de ${descricao}, achei ${n}.`);
    texto = texto.replace(padrao, novo);
  };
  const nome = (texto.match(/"database_name":\s*"([^"]+)"/) || [])[1];
  if (!nome) throw new Error('wrangler.jsonc: database_name não encontrado.');
  trocar(/"main":\s*"src\/index\.js"/g, '"main": "src/producao.js"', '"main": "src/index.js"');
  trocar(/\n[ \t]*"assets":\s*\{[^{}]*\},?/g, '', 'bloco "assets"');
  if (remoto) {
    trocar(new RegExp(`"database_id":\\s*"${ID_VAZIO}"`, 'g'), `"database_id": "${idDoBancoRemoto(nome)}"`, 'database_id vazio');
  }
  writeFileSync(CONFIG_PRODUCAO, `// Gerado por scripts/producao.mjs a partir de wrangler.jsonc. Não editar nem versionar.\n${texto}`);
  return CONFIG_PRODUCAO;
}
