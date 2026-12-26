/**
 * スマホの帯のボタン。見た目は 36px にそろえ、押せる所だけを上下に 2px ずつ広げる。
 * 重ねる位置は枠 (1px) の内側から数えるので、3px 外へ出す。
 */
export const BAND_BUTTON_CLASS =
    "relative shrink-0 after:absolute after:-inset-y-[3px] after:inset-x-0 after:content-['']";
