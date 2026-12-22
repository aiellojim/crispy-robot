import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, buildSearch } from './route.js';
test('parseRoute：不合法的值退回預設', () => {
  assert.deepEqual(parseRoute('?project=a&tab=4'), { project: 'a', tab: 4, page: 'home' });
  assert.deepEqual(parseRoute('?tab=9&page=xx'), { project: null, tab: null, page: 'home' });
});
test('buildSearch：保留其他參數、切換時清掉舊的', () => {
  assert.equal(buildSearch('?x=1&page=calendar', { project: 'a', tab: 0 }), '?x=1&project=a&tab=0');
  assert.equal(buildSearch('?project=a&tab=2', {}), '');
});
