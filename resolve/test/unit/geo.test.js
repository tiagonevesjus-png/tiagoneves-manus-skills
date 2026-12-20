import { it } from 'node:test';
import assert from 'node:assert/strict';
import { distanciaMetros, caixa, aproximar } from '../../src/geo.js';

it('distância em linha reta conhecida (1 grau de latitude ~ 111 km)', () => {
  const d = distanciaMetros(0, 0, 1, 0);
  assert.ok(Math.abs(d - 111195) < 50, String(d));
});

it('caixa contém o círculo', () => {
  const lat = -23.55;
  const lng = -46.63;
  const b = caixa(lat, lng, 10);
  assert.ok(distanciaMetros(lat, lng, b.latMax, lng) >= 9990);
  assert.ok(distanciaMetros(lat, lng, lat, b.lngMax) >= 9990);
});

it('aproxima para duas casas decimais', () => {
  assert.equal(aproximar(-23.556789), -23.56);
  assert.equal(aproximar(null), null);
});
