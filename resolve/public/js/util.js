const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dia = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
const dataCompleta = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const fmtMoeda = (centavos) => moeda.format((centavos || 0) / 100);
export const fmtDataHora = (ms) => (ms ? dataHora.format(new Date(ms)) : '');
export const fmtHora = (ms) => (ms ? hora.format(new Date(ms)) : '');
export const fmtDia = (ms) => (ms ? dia.format(new Date(ms)) : '');
export const fmtDataCompleta = (ms) => (ms ? dataCompleta.format(new Date(ms)) : '');

export function fmtDistancia(m) {
  if (m === null || m === undefined) return '';
  if (m < 1000) return `${Math.max(50, Math.round(m / 50) * 50)} m`;
  return `${(m / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;
}

export function fmtDuracao(min) {
  if (!min) return '';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

// "80", "80,5", "1.250,90" -> centavos
export function lerMoeda(texto) {
  const limpo = String(texto || '')
    .replace(/[^\d,.]/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '')
    .replace(',', '.');
  const n = Number(limpo);
  if (!limpo || !Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export function centavosParaTexto(c) {
  if (c === null || c === undefined) return '';
  return (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtTelefone(digitos) {
  const d = String(digitos || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return digitos || '';
}

export const linkWhatsApp = (digitos) => `https://wa.me/${String(digitos).replace(/\D/g, '')}`;
export const linkLigar = (digitos) => `tel:+${String(digitos).replace(/\D/g, '')}`;
export const linkMapa = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export function fusoDoAparelho() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
  } catch {
    return 'America/Sao_Paulo';
  }
}

export function dataISO(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function minutosParaHora(min) {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

export function horaParaMinutos(txt) {
  const [h, m] = String(txt || '').split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export const STATUS = {
  buscando: 'Procurando profissional',
  sem_profissional: 'Sem profissional',
  aceito: 'Aceito',
  a_caminho: 'A caminho',
  chegou: 'Profissional chegou',
  em_andamento: 'Em andamento',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

export const STATUS_OFERTA = {
  pendente: 'Aguardando',
  aceita: 'Aceita',
  recusada: 'Recusada',
  expirada: 'Expirou',
  cancelada: 'Cancelada pelo cliente',
  conflito: 'Conflito de agenda',
};

export const ATIVOS = ['aceito', 'a_caminho', 'chegou', 'em_andamento'];
