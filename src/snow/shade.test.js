import test from 'node:test';
import assert from 'node:assert/strict';
import { resizePile, sweep } from './pile.js';
import { paintFloor, paintEdge, iciclesBetween, edgeDrop, floorTop, FLOOR_H, EDGE_H, HIGH } from './shade.js';

test('雪堆高度在畫布範圍內，冰柱不會超出頁首畫布', () => {
  const h = resizePile(null, 3000).fill(1);
  for (let x = 0; x < 3000; x += 3) assert.ok(floorTop(h, x, HIGH) <= HIGH);
  const ice = iciclesBetween(h, 0, 3000);
  assert.ok(ice.length > 20 && ice.length < 140);
  assert.ok(ice.every((c) => edgeDrop(h, c.x) + c.len < EDGE_H));
});
test('沒有雪就完全透明；掃掉的地方沒有冰柱', () => {
  const none = resizePile(null, 200), a = new Uint8ClampedArray(64 * FLOOR_H * 4), b = new Uint8ClampedArray(64 * EDGE_H * 4);
  paintFloor(a, { h: none, x0: 0, s: 1, w: 64, cap: HIGH, dark: false }); paintEdge(b, { h: none, x0: 0, s: 1, w: 64, dark: true });
  assert.ok(a.every((v) => v === 0) && b.every((v) => v === 0));
  const h = resizePile(null, 1000).fill(1);
  sweep(h, 200, 600);
  assert.equal(iciclesBetween(h, 230, 570).filter((c) => c.x > 220 && c.x < 580).length, 0);
});
test('相鄰兩塊接起來沒有縫（同一欄算出來的雪高相同）', () => {
  const h = resizePile(null, 200).fill(0.8), one = new Uint8ClampedArray(128 * FLOOR_H * 4), two = new Uint8ClampedArray(64 * FLOOR_H * 4);
  paintFloor(one, { h, x0: 0, s: 1, w: 128, cap: 30, dark: false }); paintFloor(two, { h, x0: 64, s: 1, w: 64, cap: 30, dark: false });
  const at = (p, w, x, y) => p.slice((y * w + x) * 4, (y * w + x) * 4 + 4).join();
  for (let y = 0; y < FLOOR_H; y++) assert.equal(at(one, 128, 64, y), at(two, 64, 0, y));
});
