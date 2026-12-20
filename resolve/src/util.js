export function novoId() {
  return crypto.randomUUID();
}

export function primeiroNome(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  return partes[0] || 'Cliente';
}

// "Maria Souza Lima" -> "Maria L."
export function nomeCurto(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return 'Profissional';
  if (partes.length === 1) return partes[0];
  return `${partes[0]} ${partes[partes.length - 1][0].toUpperCase()}.`;
}

export function marcadores(n) {
  return Array.from({ length: n }, () => '?').join(', ');
}
