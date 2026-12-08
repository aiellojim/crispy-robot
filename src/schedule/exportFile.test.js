import test from 'node:test';
import assert from 'node:assert/strict';
import { safeName, svgDataUrl, printHtml } from './exportFile.js';

test('safeName：去掉檔名不能用的字元，保留中文與空白，空字串給預設', () => {
  assert.equal(safeName('台北花園 A/B:C project timeline'), '台北花園 A_B_C project timeline');
  assert.equal(safeName('a\u0001b'), 'a_b');
  assert.equal(safeName(''), 'timeline');
  assert.equal(safeName('x'.repeat(200)).length, 80);
});

test('svgDataUrl：可還原成原本的 SVG', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 & 符號</text></svg>';
  const url = svgDataUrl(svg);
  assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'));
  assert.equal(decodeURIComponent(url.split(',').slice(1).join(',')), svg);
});

test('printHtml：A3 橫向無邊界、每頁一個區塊、標題去掉尖括號', () => {
  const html = printHtml(['<svg id="a"></svg>', '<svg id="b"></svg>'], 'X <b> & Y');
  assert.ok(html.includes('size:420mm 297mm') && html.includes('margin:0'));
  assert.equal((html.match(/<div class="p">/g) || []).length, 2);
  assert.ok(html.includes('<title>X b  Y</title>'));
});
