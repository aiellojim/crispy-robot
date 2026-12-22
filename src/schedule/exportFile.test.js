import test from 'node:test';
import assert from 'node:assert/strict';
import { safeName, svgDataUrl, buildPdf, PDF_PAGE } from './exportFile.js';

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

// 假的 JPEG 內容（只要是位元組就行；buildPdf 不解碼它）
const fakeJpeg = (n) => Uint8Array.from([0xff, 0xd8, ...Array.from({ length: n }, (_, i) => (i * 7 + 3) % 256), 0xff, 0xd9]);
const latin1 = (u8) => Array.from(u8, (b) => String.fromCharCode(b)).join(''); // 一個位元組對一個字元，位移不變

test('buildPdf：A4 橫向、每張圖一頁、標題用 UTF-16BE', () => {
  const pdf = buildPdf([{ bytes: fakeJpeg(100), width: 3174, height: 2246 }, { bytes: fakeJpeg(50), width: 3174, height: 2246 }], { title: '台A' });
  const txt = latin1(pdf);
  assert.ok(txt.startsWith('%PDF-1.4'));
  assert.ok(txt.trimEnd().endsWith('%%EOF'));
  assert.equal((txt.match(/\/Type \/Page \//g) || []).length, 2);
  assert.equal((txt.match(/\/MediaBox \[0 0 841\.89 595\.28\]/g) || []).length, 2);
  assert.ok(PDF_PAGE.w > PDF_PAGE.h, '橫向');
  assert.ok(txt.includes('/Count 2'));
  assert.ok(txt.includes('/Title <FEFF53F00041>'));
  assert.ok(txt.includes('/Filter /DCTDecode') && txt.includes('/Width 3174') && txt.includes('/Height 2246'));
});

test('buildPdf：xref 的位移正確（每個物件都從 "N 0 obj" 開始）、圖片位元組原樣嵌入', () => {
  const jpg = fakeJpeg(300);
  const pdf = buildPdf([{ bytes: jpg, width: 10, height: 7 }]);
  const txt = latin1(pdf);
  const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(txt)[1]);
  assert.equal(txt.slice(startxref, startxref + 4), 'xref');
  const lines = txt.slice(startxref).split('\n');
  const size = Number(lines[1].split(' ')[1]);
  assert.equal(size, 4 + 3);
  for (let k = 1; k < size; k++) {
    const entry = lines[2 + k];
    assert.equal(entry.length, 19, 'xref 每列 20 bytes（含換行）');
    const off = Number(entry.slice(0, 10));
    assert.equal(txt.slice(off, off + `${k} 0 obj`.length), `${k} 0 obj`);
  }
  // JPEG 原樣出現在檔案裡，長度宣告也對
  assert.ok(txt.includes(latin1(jpg)));
  assert.ok(txt.includes(`/Length ${jpg.length}`));
});

test('buildPdf：沒有頁面時丟錯', () => {
  assert.throws(() => buildPdf([]), /沒有可輸出的頁面/);
});
