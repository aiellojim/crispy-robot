import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, deposit, sweep, resizePile, inSnowSeason } from './pile.js';

const sum = (h) => h.reduce((a, b) => a + b, 0);
test('inSnowSeason：12–2 月', () => {
  assert.equal(inSnowSeason(new Date(2026, 11, 1)), true);
  assert.equal(inSnowSeason(new Date(2027, 1, 28)), true);
  assert.equal(inSnowSeason(new Date(2027, 2, 1)), false);
  assert.equal(inSnowSeason(new Date(2026, 10, 30)), false);
});
test('deposit：總量正確、不超過 1、不會寫到界外', () => {
  const h = resizePile(null, 400);
  deposit(h, 200, 0.5);
  assert.ok(Math.abs(sum(h) - 0.5) < 1e-4);
  for (let i = 0; i < 5000; i++) deposit(h, (i * 37) % 400, 0.5);
  assert.ok(h.every((v) => v >= 0 && v <= 1.0001) && sum(h) / h.length > 0.9);
  assert.doesNotThrow(() => { deposit(h, -50, 1); deposit(h, 9999, 1); });
});
test('sweep：掃過的地方清空，遠處不動', () => {
  const h = resizePile(null, 800).fill(1);
  assert.ok(sweep(h, 200, 300) > 20);
  assert.equal(h[250 / CELL | 0], 0);
  assert.equal(h[500 / CELL], 1);
  assert.equal(sweep(resizePile(null, 800), 200, 300), 0);
});
test('resizePile：改寬度保留積雪', () => {
  const h = resizePile(resizePile(null, 400).fill(0.5), 900);
  assert.equal(h.length, 226);
  assert.ok(h.every((v) => v === 0.5));
});
