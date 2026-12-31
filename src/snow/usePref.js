// 下雪特效開關：存在這台瀏覽器，預設開。個人設定的開關與 SnowLayer 共用同一個值。
import { useSyncExternalStore } from "react";
const KEY = "hotel-dash-snow", EVT = "hotel-dash-snow-change";
let memory = null; // 無痕模式寫不進 localStorage 時，至少這次開頁有效
const read = () => { try { return (localStorage.getItem(KEY) ?? memory) !== "off"; } catch { return memory !== "off"; } };
const subscribe = (f) => { window.addEventListener(EVT, f); window.addEventListener("storage", f); return () => { window.removeEventListener(EVT, f); window.removeEventListener("storage", f); }; };
const set = (on) => { memory = on ? "on" : "off"; try { localStorage.setItem(KEY, memory); } catch { /* 用 memory */ } window.dispatchEvent(new Event(EVT)); };
export const useSnowPref = () => [useSyncExternalStore(subscribe, read), set];
