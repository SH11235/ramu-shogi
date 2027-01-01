/**
 * 手送りの行で、大きく動くボタンの当たりを見た目より 4px 外へ広げる。見た目が 36px でも 40px 押せる。
 * 1 手送りに近づかない向きか、間の広い向きへ広げる。位置は枠線の内側から測るので、枠線の 1px を足す。
 */
export const HIT_AREA_LEFT =
    "relative before:absolute before:inset-y-0 before:-left-[5px] before:right-0";
export const HIT_AREA_RIGHT =
    "relative before:absolute before:inset-y-0 before:left-0 before:-right-[5px]";
