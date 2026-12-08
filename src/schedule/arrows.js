// 相依箭頭的路徑（純函式）。FS：從前置的右端出發，接到後續的左端。
// 座標單位是畫面 px；y 為各列的垂直中線。

/**
 * @param {object} o
 * @param {number} o.x1 前置右端 x    @param {number} o.y1 前置所在列的中線
 * @param {number} o.x2 後續左端 x    @param {number} o.y2 後續所在列的中線
 * @param {number} [o.rowH] 列高      @param {number} [o.gap] 出發後先往右走的距離
 * @returns {number[][]} 折線頂點 [[x,y], …]，最後一點是箭頭尖端
 */
export function routeFS({ x1, y1, x2, y2, rowH = 38, gap = 8 }) {
  const room = 6; // 箭頭本身的長度，至少要留這麼多水平空間
  if (x2 >= x1 + gap + room) {
    return [[x1, y1], [x1 + gap, y1], [x1 + gap, y2], [x2, y2]];
  }
  // 後續的起點太靠前（緊接、重疊、或違反相依）：先往右出發，沿列與列之間的縫繞到後續左邊再進場
  const yb = y2 > y1 ? y2 - rowH / 2 : y1 + rowH / 2;
  return [[x1, y1], [x1 + gap, y1], [x1 + gap, yb], [x2 - gap, yb], [x2 - gap, y2], [x2, y2]];
}

export const toPath = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');

/** 箭頭尖端（指向右）的三角形頂點字串，給 <polygon points>。 */
export function arrowHead(x, y, size = 5) {
  return `${x},${y} ${x - size},${y - size * 0.7} ${x - size},${y + size * 0.7}`;
}
