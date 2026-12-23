import { html, useEffect, useRef, useState, createContext, useContext } from '../vendor/preact-htm.js';
import { STATUS, STATUS_OFERTA } from './util.js';

export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function ir(caminho) {
  const alvo = `#/${caminho}`;
  if (location.hash !== alvo) location.hash = alvo;
}

export function Topo({ titulo, voltar }) {
  const app = useApp();
  return html`<header class="topo">
    ${voltar
      ? html`<button class="voltar" aria-label="Voltar" onClick=${() => (typeof voltar === 'function' ? voltar() : ir(voltar))}>←</button>`
      : null}
    ${titulo ? html`<div class="titulo">${titulo}</div>` : html`<div class="marca">Resolve</div>`}
    <span
      class=${`ponto-conexao${app.conectado ? '' : ' off'}`}
      title=${app.conectado ? 'Conectado' : 'Sem conexão'}
      aria-label=${app.conectado ? 'Conectado' : 'Sem conexão'}
    ></span>
  </header>`;
}

export function SeloStatus({ status, oferta = false }) {
  const texto = oferta ? STATUS_OFERTA[status] || status : STATUS[status] || status;
  return html`<span class=${`selo-status ${status}`}>${texto}</span>`;
}

export function Passos({ total, atual }) {
  return html`<div class="passos" aria-label=${`Passo ${atual} de ${total}`}>
    ${Array.from({ length: total }, (_, i) => html`<span class=${i < atual ? 'feito' : ''}></span>`)}
  </div>`;
}

// Segundos restantes até `ate` (horário do servidor), corrigindo a diferença de relógio do aparelho.
export function useRestante(ate, deslocamento) {
  const calc = () => (ate ? Math.max(0, ate - (Date.now() + (deslocamento || 0))) : 0);
  const [ms, setMs] = useState(calc);
  useEffect(() => {
    setMs(calc());
    if (!ate) return undefined;
    const id = setInterval(() => setMs(calc()), 250);
    return () => clearInterval(id);
  }, [ate, deslocamento]);
  return ms;
}

export function Contagem({ restanteMs, totalMs }) {
  const r = 32;
  const circ = 2 * Math.PI * r;
  const frac = totalMs ? Math.max(0, Math.min(1, restanteMs / totalMs)) : 0;
  return html`<div class="contagem" aria-label=${`${Math.ceil(restanteMs / 1000)} segundos para responder`}>
    <svg width="76" height="76" viewBox="0 0 76 76">
      <circle cx="38" cy="38" r=${r} fill="none" stroke="var(--primaria-clara)" stroke-width="7" />
      <circle
        cx="38"
        cy="38"
        r=${r}
        fill="none"
        stroke=${frac < 0.25 ? 'var(--perigo)' : 'var(--primaria)'}
        stroke-width="7"
        stroke-linecap="round"
        stroke-dasharray=${circ}
        stroke-dashoffset=${circ * (1 - frac)}
      />
    </svg>
    <div class="num">${Math.ceil(restanteMs / 1000)}</div>
  </div>`;
}

export function Toasts({ itens }) {
  return html`<div class="toasts" role="status" aria-live="polite">
    ${itens.map((t) => html`<div key=${t.id} class=${`toast ${t.tipo || ''}`}>${t.texto}</div>`)}
  </div>`;
}

export function Carregando({ texto = 'Carregando…' }) {
  return html`<div class="vazio"><div class="giro"></div>${texto}</div>`;
}

export function useMontado() {
  const r = useRef(true);
  useEffect(() => () => (r.current = false), []);
  return r;
}
