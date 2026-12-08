// 輸入法（中文、日文等）選字時，確認選字的 Enter 不能當成「送出」。
// 各瀏覽器的差異：
//  - Chrome：選字確認的 keydown 帶 isComposing = true。
//  - Safari：compositionend 先於這個 keydown，isComposing 已是 false，但 keyCode 為 229。
//  所以一併判斷：正在組字、isComposing、keyCode 229、以及剛結束組字不到 80 毫秒。
// 用法：
//   const ime = useIme();
//   <input {...ime.props} onKeyDown={(e) => { if (e.key === "Enter" && !ime.isComposingKey(e)) submit(); }} />
import { useRef } from "react";

export function useIme() {
  const composing = useRef(false);
  const endedAt = useRef(0);
  return {
    props: {
      onCompositionStart: () => { composing.current = true; },
      onCompositionEnd: () => { composing.current = false; endedAt.current = Date.now(); },
    },
    isComposingKey: (e) =>
      composing.current || !!(e.nativeEvent?.isComposing ?? e.isComposing) || e.keyCode === 229 || Date.now() - endedAt.current < 80,
  };
}
