// 網址 ↔ 畫面：?project=<id>&tab=<0-5>（專案頁）、?page=calendar|overview（列表頁的分頁）。
// 用查詢參數而不是 hash，避免跟 Supabase 登入回跳的 #access_token／?code 打架；其他參數原樣保留。
const PAGES = ["home", "calendar", "overview"];
export function parseRoute(search) {
  const q = new URLSearchParams(search), tab = q.get("tab"), page = q.get("page");
  return { project: q.get("project") || null, tab: /^[0-5]$/.test(tab ?? "") ? +tab : null, page: PAGES.includes(page) ? page : "home" };
}
export function buildSearch(search, { project = null, tab = null, page = "home" }) {
  const q = new URLSearchParams(search);
  ["project", "tab", "page"].forEach((k) => q.delete(k));
  if (project) { q.set("project", project); if (tab !== null) q.set("tab", tab); } else if (page !== "home") q.set("page", page);
  const s = q.toString();
  return s ? `?${s}` : "";
}
export const readRoute = () => parseRoute(window.location.search);
/** push＝新增一筆瀏覽紀錄（從列表進專案，上一頁可回來）；否則只改目前這筆。 */
export function writeRoute(to, push) {
  const url = window.location.pathname + buildSearch(window.location.search, to) + window.location.hash;
  if (push) window.history.pushState({ fromList: true }, "", url);
  else window.history.replaceState(window.history.state, "", url);
}
