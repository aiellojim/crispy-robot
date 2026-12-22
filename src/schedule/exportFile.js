// 匯出檔案的瀏覽器端輔助：SVG → PNG 下載、SVG → PDF 下載（A4 橫向，直接產生檔案，不經瀏覽器列印視窗）。
// 版面本身在 exportSvg.js（純函式）；這裡只處理 DOM／下載。
import { PAGE } from './exportSvg.js';

export const safeName = (s) => [...String(s || 'timeline')].map((ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? '_' : ch)).join('').trim().slice(0, 80) || 'timeline';

export const svgDataUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('SVG 轉圖片失敗'));
    img.src = url;
  });
}

/** 一頁 SVG → PNG Blob（預設 2 倍，約 3174 × 2246）。用 data URL 載入，canvas 不會被污染。 */
export async function svgToPngBlob(svg, scale = 2) {
  const img = await loadImage(svgDataUrl(svg));
  const c = document.createElement('canvas');
  c.width = PAGE.w * scale; c.height = PAGE.h * scale;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('產生 PNG 失敗'))), 'image/png'));
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** 每頁一個 PNG；多頁時檔名加 -p1、-p2。 */
export async function downloadPngs(pages, baseName) {
  for (let i = 0; i < pages.length; i++) {
    const blob = await svgToPngBlob(pages[i]);
    downloadBlob(blob, `${safeName(baseName)}${pages.length > 1 ? `-p${i + 1}` : ''}.png`);
    if (i < pages.length - 1) await new Promise((r) => setTimeout(r, 300)); // 連續下載給瀏覽器一點間隔
  }
}

/* ───────────────────────── PDF（A4 橫向，直接產生） ─────────────────────────
 * 為什麼不用列印視窗：Safari 不支援 @page { size }（含 landscape），列印視窗一律預設直向，
 * 手動改橫向還會因為頁面寬度不符而爆版、分很多頁。直接產生 PDF 就不受瀏覽器影響。
 * 作法：每頁 SVG → canvas → JPEG，嵌進一頁 A4 橫向的 PDF（版面比例 1587:1123 與 A4 的 297:210 相同，直接鋪滿）。
 * 取捨：頁面是圖片，PDF 內的文字不能選取、複製；要向量文字請用 Chrome 的列印功能自行輸出。 */

/** A4 橫向，單位 pt（1pt = 1/72 吋）。 */
export const PDF_PAGE = { w: 841.89, h: 595.28 };

const enc = new TextEncoder();
// PDF 的文字字串用 UTF-16BE 十六進位（支援中文標題）
const pdfText = (str) => `<FEFF${String(str).split('').map((ch) => ch.charCodeAt(0).toString(16).padStart(4, '0')).join('').toUpperCase()}>`;

/**
 * 組出 PDF 檔的位元組。每個 image 是一頁：{ bytes: Uint8Array（JPEG 檔內容）, width, height（像素）}。
 * 純函式，沒有 DOM；結構：Catalog、Pages、Info，之後每頁 3 個物件（Page、Contents、Image）。
 */
export function buildPdf(images, { title = '', page = PDF_PAGE } = {}) {
  if (!images?.length) throw new Error('沒有可輸出的頁面');
  const chunks = [];
  let len = 0;
  const offsets = [];
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
  const obj = (n, parts) => { offsets[n] = len; put(`${n} 0 obj\n`); parts.forEach(put); put('\nendobj\n'); };
  const f = (n) => n.toFixed(2);

  put('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  const n = images.length;
  obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  obj(2, [`<< /Type /Pages /Count ${n} /Kids [${images.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`]);
  obj(3, [`<< /Title ${pdfText(title)} /Producer (hotel-dashboard) >>`]);
  images.forEach((im, i) => {
    const pid = 4 + i * 3;
    const content = `q ${f(page.w)} 0 0 ${f(page.h)} 0 0 cm /Im0 Do Q`;
    obj(pid, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(page.w)} ${f(page.h)}] /Resources << /XObject << /Im0 ${pid + 2} 0 R >> >> /Contents ${pid + 1} 0 R >>`]);
    obj(pid + 1, [`<< /Length ${content.length} >>\nstream\n`, content, '\nendstream']);
    obj(pid + 2, [
      `<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`,
      im.bytes, '\nendstream',
    ]);
  });
  const total = 4 + n * 3;
  const xrefAt = len;
  put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let k = 1; k < total; k++) put(`${String(offsets[k]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

  const out = new Uint8Array(len);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

/** 一頁 SVG → JPEG（預設 2 倍，3174 × 2246，鋪在 A4 橫向約 270 dpi）。 */
export async function svgToJpeg(svg, scale = 2, quality = 0.92) {
  const img = await loadImage(svgDataUrl(svg));
  const c = document.createElement('canvas');
  c.width = PAGE.w * scale; c.height = PAGE.h * scale;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('產生 JPEG 失敗'))), 'image/jpeg', quality));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height };
}

/** 全部頁面合成一個 A4 橫向 PDF 並下載（一頁一張圖，依序處理，避免同時佔用太多記憶體）。 */
export async function downloadPdf(pages, baseName) {
  const images = [];
  for (const svg of pages) images.push(await svgToJpeg(svg));
  const pdf = buildPdf(images, { title: baseName });
  downloadBlob(new Blob([pdf], { type: 'application/pdf' }), `${safeName(baseName)}.pdf`);
}
