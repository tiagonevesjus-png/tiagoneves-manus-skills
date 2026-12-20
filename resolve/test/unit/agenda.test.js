import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  partesLocais,
  localParaUtc,
  cabeNaDisponibilidade,
  conflita,
  iniciosDoDia,
  validarIntervalos,
  dataValida,
  fusoValido,
} from '../../src/agenda.js';

const SP = 'America/Sao_Paulo';

it('converte hora local para UTC e volta', () => {
  const t = localParaUtc(2027, 3, 15, 10 * 60 + 30, SP);
  assert.equal(new Date(t).toISOString(), '2027-03-15T13:30:00.000Z');
  const p = partesLocais(t, SP);
  assert.deepEqual([p.ano, p.mes, p.dia, p.hora, p.minuto, p.diaSemana], [2027, 3, 15, 10, 30, 1]);
});

it('funciona em fuso com horário de verão (Nova York)', () => {
  const inverno = localParaUtc(2027, 1, 10, 9 * 60, 'America/New_York');
  const verao = localParaUtc(2027, 7, 10, 9 * 60, 'America/New_York');
  assert.equal(new Date(inverno).toISOString(), '2027-01-10T14:00:00.000Z');
  assert.equal(new Date(verao).toISOString(), '2027-07-10T13:00:00.000Z');
});

it('atendimento precisa caber no intervalo semanal do mesmo dia', () => {
  const seg = [{ dia_semana: 1, inicio_min: 8 * 60, fim_min: 12 * 60 }];
  const ini = localParaUtc(2027, 3, 15, 11 * 60, SP); // segunda 11h
  assert.equal(cabeNaDisponibilidade(ini, ini + 60 * 60000, SP, seg), true);
  assert.equal(cabeNaDisponibilidade(ini, ini + 61 * 60000, SP, seg), false);
  const ter = localParaUtc(2027, 3, 16, 9 * 60, SP);
  assert.equal(cabeNaDisponibilidade(ter, ter + 30 * 60000, SP, seg), false);
  const quase = localParaUtc(2027, 3, 15, 23 * 60 + 30, SP);
  const todoDia = [{ dia_semana: 1, inicio_min: 0, fim_min: 1440 }];
  assert.equal(cabeNaDisponibilidade(quase, quase + 60 * 60000, SP, todoDia), false, 'atravessou a meia-noite');
  assert.equal(cabeNaDisponibilidade(quase, quase + 30 * 60000, SP, todoDia), true);
});

it('conflito de reservas considera intervalos semiabertos', () => {
  const r = [{ inicio: 100, fim: 200 }];
  assert.equal(conflita(200, 300, r), false);
  assert.equal(conflita(0, 100, r), false);
  assert.equal(conflita(150, 160, r), true);
  assert.equal(conflita(50, 250, r), true);
});

it('gera inícios do dia respeitando antecedência', () => {
  const agora = localParaUtc(2027, 3, 15, 9 * 60 + 10, SP);
  const lista = iniciosDoDia({ data: '2027-03-15', fuso: SP, passoMin: 30, agora, antecedenciaMin: 60, horizonteDias: 30 });
  assert.equal(partesLocais(lista[0], SP).minutosDoDia, 10 * 60 + 30);
  assert.equal(partesLocais(lista[lista.length - 1], SP).minutosDoDia, 23 * 60 + 30);
});

it('valida intervalos semanais', () => {
  assert.equal(validarIntervalos([{ dia_semana: 1, inicio_min: 480, fim_min: 720 }]), null);
  assert.match(validarIntervalos([{ dia_semana: 1, inicio_min: 720, fim_min: 480 }]), /fim/);
  assert.match(
    validarIntervalos([
      { dia_semana: 1, inicio_min: 480, fim_min: 720 },
      { dia_semana: 1, inicio_min: 700, fim_min: 800 },
    ]),
    /sobrepostos/,
  );
  assert.match(validarIntervalos([{ dia_semana: 7, inicio_min: 480, fim_min: 720 }]), /Dia/);
});

it('valida datas e fusos', () => {
  assert.equal(dataValida('2027-02-29'), false);
  assert.equal(dataValida('2028-02-29'), true);
  assert.equal(dataValida('2027-13-01'), false);
  assert.equal(fusoValido('America/Sao_Paulo'), true);
  assert.equal(fusoValido('Lua/Base'), false);
});
