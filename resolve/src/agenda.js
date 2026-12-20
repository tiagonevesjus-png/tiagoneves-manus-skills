// Cálculos de agenda com fuso horário (IANA), sem bibliotecas externas.

const formatadores = new Map();
const DIAS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function formatador(fuso) {
  let f = formatadores.get(fuso);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: fuso,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formatadores.set(fuso, f);
  }
  return f;
}

export function fusoValido(fuso) {
  if (typeof fuso !== 'string' || fuso.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: fuso });
    return true;
  } catch {
    return false;
  }
}

export function partesLocais(ms, fuso) {
  const p = {};
  for (const { type, value } of formatador(fuso).formatToParts(new Date(ms))) p[type] = value;
  const hora = Number(p.hour) % 24;
  const minuto = Number(p.minute);
  return {
    ano: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora,
    minuto,
    segundo: Number(p.second),
    diaSemana: DIAS[p.weekday],
    minutosDoDia: hora * 60 + minuto,
  };
}

// Diferença (ms) entre o relógio local do fuso e o UTC naquele instante.
export function deslocamentoMs(ms, fuso) {
  const p = partesLocais(ms, fuso);
  const comoUtc = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
  return comoUtc - Math.floor(ms / 1000) * 1000;
}

// Data e hora locais de um fuso -> instante UTC (ms).
export function localParaUtc(ano, mes, dia, minutosDoDia, fuso) {
  const palpite = Date.UTC(ano, mes - 1, dia, 0, minutosDoDia);
  let utc = palpite - deslocamentoMs(palpite, fuso);
  utc = palpite - deslocamentoMs(utc, fuso);
  return utc;
}

// O atendimento [inicio, fim) precisa caber num intervalo semanal do mesmo dia local.
export function cabeNaDisponibilidade(inicio, fim, fuso, intervalos) {
  if (!intervalos || !intervalos.length) return false;
  const a = partesLocais(inicio, fuso);
  const b = partesLocais(fim - 1, fuso);
  if (a.ano !== b.ano || a.mes !== b.mes || a.dia !== b.dia) return false;
  const iniMin = a.minutosDoDia;
  const fimMin = iniMin + Math.ceil((fim - inicio) / 60000);
  return intervalos.some((i) => i.dia_semana === a.diaSemana && i.inicio_min <= iniMin && fimMin <= i.fim_min);
}

export function conflita(inicio, fim, reservas) {
  return reservas.some((r) => r.inicio < fim && r.fim > inicio);
}

export function dataValida(data) {
  if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const [a, m, d] = data.split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1, d));
  return t.getUTCFullYear() === a && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// Inícios possíveis num dia local, respeitando antecedência mínima e horizonte.
export function iniciosDoDia({ data, fuso, passoMin, agora, antecedenciaMin, horizonteDias }) {
  const [ano, mes, dia] = data.split('-').map(Number);
  const minimo = agora + antecedenciaMin * 60000;
  const maximo = agora + horizonteDias * 86400000;
  const lista = [];
  for (let m = 0; m < 1440; m += passoMin) {
    const t = localParaUtc(ano, mes, dia, m, fuso);
    if (t >= minimo && t <= maximo) lista.push(t);
  }
  return lista;
}

export function validarIntervalos(intervalos) {
  if (!Array.isArray(intervalos) || intervalos.length > 21) return 'Envie no máximo 21 intervalos.';
  const porDia = new Map();
  for (const i of intervalos) {
    if (!i || typeof i !== 'object') return 'Intervalo inválido.';
    const { dia_semana: d, inicio_min: a, fim_min: b } = i;
    if (!Number.isInteger(d) || d < 0 || d > 6) return 'Dia da semana inválido.';
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b > 1440 || b <= a) {
      return 'Horário inválido: o fim precisa ser depois do início.';
    }
    if (b - a < 15) return 'Cada intervalo precisa ter pelo menos 15 minutos.';
    const lista = porDia.get(d) || [];
    if (lista.some((x) => x.inicio_min < b && x.fim_min > a)) return 'Há intervalos sobrepostos no mesmo dia.';
    lista.push(i);
    if (lista.length > 3) return 'Use no máximo 3 intervalos por dia.';
    porDia.set(d, lista);
  }
  return null;
}
