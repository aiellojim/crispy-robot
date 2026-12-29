// 批次刪除（2026-12-29）：算出實際要刪哪些項目、相依怎麼重接、預覽要列什麼。純函式，不碰資料庫與畫面。
//
// 規則：
//   - 勾到階段 = 連同底下所有項目一起刪（expandSelection）。單筆刪除不展開，沿用「子項目移到最上層」。
//   - 重接：A → B → C 刪掉 B，改成 A → C；連刪多項會一路接到最近的保留項目，延遲天數沿路相加
//     （與 template.js 略過模組時的前置接力同一規則）。同一對有多條路徑取最大延遲。
//   - 日期一律不動。重接後的限制只會比原本寬鬆（拿掉了被刪項目的工期），不會多出違反。

/** 勾選的 id → 連同底下所有子項目。 */
export function expandSelection(items, ids) {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const it of items) if (it.parentId && out.has(it.parentId) && !out.has(it.id)) { out.add(it.id); grew = true; }
  }
  return out;
}

/** 勾／取消勾一個項目（含其子項目）。取消時，上層階段也一併取消（否則刪階段仍會帶走它）。 */
export function toggleSelection(items, selected, id) {
  const next = new Set(selected);
  const group = expandSelection(items, [id]);
  if (next.has(id)) {
    for (const g of group) next.delete(g);
    const byId = new Map(items.map((i) => [i.id, i]));
    for (let p = byId.get(id)?.parentId, n = 0; p && n < items.length; p = byId.get(p)?.parentId, n++) next.delete(p);
  } else for (const g of group) next.add(g);
  return next;
}

/**
 * @param {{ items: object[], deps: {id,pred,succ,lag}[], ids: Iterable<string> }} p  ids = 實際要刪的項目
 * @returns {{
 *   ids: string[], removed: object[],
 *   touched: string[],                       // 會隨項目一起刪掉的相依 id
 *   add: {pred,succ,lag}[],                  // 要新增的重接相依
 *   update: {id,pred,succ,lag}[],            // 原本就有、延遲要加大的相依
 *   lostPreds: string[],                     // 原本有前置、刪完沒有任何前置的保留項目
 *   milestones: object[]                     // 被刪的里程碑
 * }}
 */
export function planDelete({ items, deps, ids }) {
  const gone = new Set([...ids].filter((id) => items.some((i) => i.id === id)));
  const preds = new Map();
  for (const d of deps) {
    if (!preds.has(d.succ)) preds.set(d.succ, []);
    preds.get(d.succ).push(d);
  }
  // 被刪項目往上找到的保留前置：Map predId → 延遲（取最大）
  const memo = new Map();
  const survivorsOf = (id, guard) => {
    if (memo.has(id)) return memo.get(id);
    const out = new Map();
    guard.add(id);
    for (const d of preds.get(id) ?? []) {
      const found = !gone.has(d.pred) ? [[d.pred, 0]] : guard.has(d.pred) ? [] : survivorsOf(d.pred, guard);
      for (const [p, lag] of found) {
        const sum = lag + d.lag;
        if (!out.has(p) || sum > out.get(p)) out.set(p, sum);
      }
    }
    guard.delete(id);
    memo.set(id, out);
    return out;
  };

  const add = [], update = [], lostPreds = [];
  for (const [succ, list] of preds) {
    if (gone.has(succ) || !list.some((d) => gone.has(d.pred))) continue;
    const direct = new Map(list.filter((d) => !gone.has(d.pred)).map((d) => [d.pred, d]));
    const bridged = new Map();
    for (const d of list) {
      if (!gone.has(d.pred)) continue;
      for (const [p, lag] of survivorsOf(d.pred, new Set())) {
        const sum = lag + d.lag;
        if (p !== succ && (!bridged.has(p) || sum > bridged.get(p))) bridged.set(p, sum);
      }
    }
    for (const [pred, lag] of bridged) {
      const cur = direct.get(pred);
      if (!cur) add.push({ pred, succ, lag });
      else if (lag > cur.lag) update.push({ id: cur.id, pred, succ, lag });
    }
    if (!direct.size && !bridged.size) lostPreds.push(succ);
  }

  const removed = items.filter((i) => gone.has(i.id));
  return {
    ids: [...gone], removed,
    touched: deps.filter((d) => gone.has(d.pred) || gone.has(d.succ)).map((d) => d.id),
    add, update, lostPreds,
    milestones: removed.filter((i) => i.kind === 'milestone'),
  };
}
