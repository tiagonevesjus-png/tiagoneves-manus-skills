// Ponto de entrada da publicação (npm run deploy): o mesmo Worker, com os arquivos de public/
// embutidos no código. O envio separado de arquivos estáticos da Cloudflare usa uma autorização
// temporária própria, e proxies que reescrevem o cabeçalho Authorization (como o das sessões
// em nuvem) fazem esse envio falhar. Embutidos, os arquivos vão junto com o Worker, numa única
// chamada autenticada pelo token da conta.
//
// src/gerado/publico.js é gerado por scripts/producao.mjs a cada publicação e não é versionado.
import { criarWorker } from './worker.js';
import { ARQUIVOS } from './gerado/publico.js';

export default criarWorker({ arquivos: ARQUIVOS });
