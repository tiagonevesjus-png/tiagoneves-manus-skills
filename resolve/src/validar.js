import { HttpError } from './http.js';

function invalido(campo, mensagem) {
  return new HttpError(400, mensagem || `Valor inválido em "${campo}".`, 'validacao', { campo });
}

const CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function texto(valor, campo, { min = 0, max = 200, padrao = '' } = {}) {
  if (valor === undefined || valor === null) valor = padrao;
  if (typeof valor !== 'string') throw invalido(campo);
  const v = valor.replace(CONTROLE, '').trim();
  if (v.length < min) throw invalido(campo, `Preencha "${campo}" (mínimo de ${min} caracteres).`);
  if (v.length > max) throw invalido(campo, `"${campo}" aceita até ${max} caracteres.`);
  return v;
}

export function inteiro(valor, campo, { min = -Infinity, max = Infinity } = {}) {
  const n = typeof valor === 'string' && valor.trim() !== '' ? Number(valor) : valor;
  if (!Number.isInteger(n) || n < min || n > max) throw invalido(campo);
  return n;
}

export function numero(valor, campo, { min = -Infinity, max = Infinity } = {}) {
  const n = typeof valor === 'string' && valor.trim() !== '' ? Number(valor) : valor;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw invalido(campo);
  return n;
}

export function booleano(valor, padrao = false) {
  if (valor === undefined || valor === null) return padrao;
  return valor === true || valor === 1 || valor === '1' || valor === 'true';
}

export function umDe(valor, campo, opcoes) {
  if (!opcoes.includes(valor)) throw invalido(campo);
  return valor;
}

export function latitude(valor) {
  return numero(valor, 'latitude', { min: -90, max: 90 });
}

export function longitude(valor) {
  return numero(valor, 'longitude', { min: -180, max: 180 });
}

// Guarda somente dígitos, com DDI 55 quando o número é brasileiro sem DDI.
export function telefone(valor) {
  if (valor === undefined || valor === null || valor === '') return '';
  if (typeof valor !== 'string') throw invalido('telefone');
  let d = valor.replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (d.length < 12 || d.length > 13) {
    throw invalido('telefone', 'Telefone inválido. Use DDD + número, por exemplo (98) 99999-1234.');
  }
  return d;
}
