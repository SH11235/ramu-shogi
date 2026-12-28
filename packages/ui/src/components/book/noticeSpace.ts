import { useSyncExternalStore } from "react";

let space = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

/** 押すボタンのある知らせと、押すまで残る知らせが、画面の下端から隠している高さ (px)。出ていなければ 0。 */
export function setNoticeSpace(next: number) {
    if (next === space) return;
    space = next;
    for (const listener of [...listeners]) listener();
}

/** 下に知らせが重なる欄は、この分だけ低くする。 */
export const useNoticeSpace = () => useSyncExternalStore(subscribe, () => space);
