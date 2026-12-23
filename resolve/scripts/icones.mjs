// Gera os ícones PNG do aplicativo a partir de um SVG (usa o Chromium do Playwright).
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PINO = `
  <path d="M256 92c-70 0-126 55-126 124 0 92 126 204 126 204s126-112 126-204c0-69-56-124-126-124z" fill="#fff"/>
  <path d="M206 214l36 36 66-70" fill="none" stroke="#0b7a5f" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/>`;

const arredondado = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0b7a5f"/>${PINO}</svg>`;
const cheio = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0b7a5f"/>${PINO}</svg>`;
const mascaravel = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0b7a5f"/><g transform="translate(256 262) scale(0.74) translate(-256 -256)">${PINO}</g></svg>`;

writeFileSync('public/icons/favicon.svg', arredondado);

const navegador = await chromium.launch();
async function gerar(svg, tamanho, arquivo) {
  const pagina = await navegador.newPage({ viewport: { width: tamanho, height: tamanho }, deviceScaleFactor: 1 });
  await pagina.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${tamanho}" height="${tamanho}" `)}</body></html>`);
  await pagina.screenshot({ path: arquivo, omitBackground: true });
  await pagina.close();
}
await gerar(arredondado, 192, 'public/icons/icon-192.png');
await gerar(arredondado, 512, 'public/icons/icon-512.png');
await gerar(mascaravel, 512, 'public/icons/icon-maskable-512.png');
await gerar(cheio, 180, 'public/icons/apple-touch-icon.png');
await navegador.close();
console.log('Ícones gerados em public/icons.');
