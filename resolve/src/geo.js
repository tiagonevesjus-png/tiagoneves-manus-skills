const RAIO_TERRA_M = 6371008.8;
const rad = (g) => (g * Math.PI) / 180;

// Distância em linha reta (fórmula de haversine). O trajeto real costuma ser maior.
export function distanciaMetros(lat1, lng1, lat2, lng2) {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * RAIO_TERRA_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

const METROS_POR_GRAU = (Math.PI / 180) * RAIO_TERRA_M;

// Retângulo que contém o círculo de busca (pré-filtro barato no banco), com 1% de folga.
export function caixa(lat, lng, raioKm) {
  const raioM = raioKm * 1000 * 1.01;
  const dLat = raioM / METROS_POR_GRAU;
  const cosLat = Math.max(0.01, Math.cos(rad(Math.abs(lat) + dLat)));
  const dLng = raioM / (METROS_POR_GRAU * cosLat);
  return { latMin: lat - dLat, latMax: lat + dLat, lngMin: lng - dLng, lngMax: lng + dLng };
}

// Duas casas decimais: célula de cerca de 1 km. Usado antes do aceite.
export function aproximar(coord) {
  if (coord === null || coord === undefined) return null;
  return Math.round(coord * 100) / 100;
}
