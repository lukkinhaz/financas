import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lerValor, formatarMoeda, valorParaCampo, formatarData,
  formatarMes, formatarMesLongo, formatarDiaLista,
} from '../js/formato.js';

const espacos = (s) => s.replace(/\s/g, ' ');

test('lerValor aceita os formatos brasileiros', () => {
  assert.equal(lerValor('1.234,56'), 123456);
  assert.equal(lerValor('12,5'), 1250);
  assert.equal(lerValor('12.5'), 1250);
  assert.equal(lerValor('0,99'), 99);
  assert.equal(lerValor('R$ 10'), 1000);
  assert.equal(lerValor('1.234'), 123400);
  assert.equal(lerValor('10,'), 1000);
  assert.equal(lerValor(' 1.000.000,00 '), 100000000);
});

test('lerValor recusa valores inválidos', () => {
  for (const t of ['', '0', '0,00', '-5', 'abc', '12,345', '1,2,3', null, undefined]) {
    assert.equal(lerValor(t), null, `deveria recusar ${t}`);
  }
});

test('lerValor com aceitarZeroENegativo', () => {
  assert.equal(lerValor('-150,00', { aceitarZeroENegativo: true }), -15000);
  assert.equal(lerValor('0', { aceitarZeroENegativo: true }), 0);
  assert.equal(lerValor('abc', { aceitarZeroENegativo: true }), null);
});

test('formatarMoeda', () => {
  assert.equal(espacos(formatarMoeda(123456)), 'R$ 1.234,56');
  assert.equal(espacos(formatarMoeda(-500)), '-R$ 5,00');
  assert.equal(espacos(formatarMoeda(0)), 'R$ 0,00');
});

test('valorParaCampo', () => {
  assert.equal(valorParaCampo(123456), '1234,56');
  assert.equal(valorParaCampo(-500), '-5,00');
  assert.equal(valorParaCampo(1000), '10,00');
  assert.equal(valorParaCampo(7), '0,07');
});

test('formatarData, formatarMes e formatarMesLongo', () => {
  assert.equal(formatarData('2026-12-02'), '02/12/2026');
  assert.equal(formatarMes('2026-12'), 'dez/2026');
  assert.equal(formatarMesLongo('2026-12'), 'dezembro de 2026');
  assert.equal(formatarMesLongo('2027-03'), 'março de 2027');
});

test('formatarDiaLista mostra o dia da semana', () => {
  assert.equal(formatarDiaLista('2026-12-02'), 'qua, 02/12');
  assert.equal(formatarDiaLista('2027-01-03'), 'dom, 03/01');
});
