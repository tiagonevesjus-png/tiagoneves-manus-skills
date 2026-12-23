// Ponto de entrada do desenvolvimento e dos testes: a interface vem do binding ASSETS.
// A publicação usa src/producao.js, com os arquivos embutidos (veja scripts/publicar.mjs).
import { criarWorker } from './worker.js';

export default criarWorker();
