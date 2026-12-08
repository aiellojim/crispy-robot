// 匯出檔案的瀏覽器端輔助：SVG → PNG 下載、SVG → PDF（開啟列印，由使用者選「儲存為 PDF」）。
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

export function printHtml(pages, title) {
  const body = pages.map((svg) => `<div class="p">${svg}</div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${String(title).replace(/[<>&]/g, '')}</title>
<style>@page{size:420mm 297mm;margin:0}html,body{margin:0;padding:0;background:#fff}
.p{width:420mm;height:297mm;overflow:hidden;page-break-after:always;break-after:page}.p:last-child{page-break-after:auto;break-after:auto}
.p svg{display:block;width:100%;height:100%}</style></head><body>${body}</body></html>`;
}

/** 開啟瀏覽器的列印視窗（A3 橫向、無邊界），讓使用者選「儲存為 PDF」。用隱藏 iframe，不會被彈出視窗阻擋。 */
export function printPdf(pages, title) {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  iframe.srcdoc = printHtml(pages, safeName(title));
  const cleanup = () => setTimeout(() => iframe.remove(), 1000);
  iframe.onload = () => {
    const w = iframe.contentWindow;
    if (!w) { iframe.remove(); return; }
    w.addEventListener('afterprint', cleanup);
    w.focus();
    w.print();
    setTimeout(() => iframe.remove(), 5 * 60 * 1000); // 沒觸發 afterprint 的保底
  };
  document.body.appendChild(iframe);
}
