import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hojeLocal, mesDe, somarMeses, ultimoDia, dataNoMes,
  inicioDoMes, fimDoMes, dataValida, mesValido,
} from '../js/datas.js';

test('hojeLocal usa a data local', () => {
  assert.equal(hojeLocal(new Date(2026, 11, 2, 23, 59)), '2026-12-02');
  assert.equal(hojeLocal(new Date(2027, 0, 5, 0, 1)), '2027-01-05');
});

test('mesDe', () => {
  assert.equal(mesDe('2026-12-02'), '2026-12');
});

test('somarMeses vira o ano nos dois sentidos', () => {
  assert.equal(somarMeses('2026-12', 1), '2027-01');
  assert.equal(somarMeses('2026-01', -1), '2025-12');
  assert.equal(somarMeses('2026-03', 13), '2027-04');
  assert.equal(somarMeses('2026-05', 0), '2026-05');
});

test('ultimoDia considera ano bissexto', () => {
  assert.equal(ultimoDia('2026-02'), 28);
  assert.equal(ultimoDia('2028-02'), 29);
  assert.equal(ultimoDia('2026-04'), 30);
  assert.equal(ultimoDia('2026-12'), 31);
});

test('dataNoMes limita ao último dia', () => {
  assert.equal(dataNoMes('2026-02', 31), '2026-02-28');
  assert.equal(dataNoMes('2026-04', 31), '2026-04-30');
  assert.equal(dataNoMes('2026-12', 5), '2026-12-05');
});

test('inicioDoMes e fimDoMes', () => {
  assert.equal(inicioDoMes('2026-12'), '2026-12-01');
  assert.equal(fimDoMes('2026-02'), '2026-02-28');
  assert.equal(fimDoMes('2026-12'), '2026-12-31');
});

test('dataValida', () => {
  assert.equal(dataValida('2028-02-29'), true);
  assert.equal(dataValida('2026-02-29'), false);
  assert.equal(dataValida('2026-13-01'), false);
  assert.equal(dataValida('2026-12-00'), false);
  assert.equal(dataValida('abc'), false);
  assert.equal(dataValida(null), false);
});

test('mesValido', () => {
  assert.equal(mesValido('2026-12'), true);
  assert.equal(mesValido('2026-00'), false);
  assert.equal(mesValido('2026-1'), false);
  assert.equal(mesValido(undefined), false);
});
