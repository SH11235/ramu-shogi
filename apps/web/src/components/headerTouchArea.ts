/**
 * 帯の高さ 32px の部品の押せる範囲を、見た目を変えずに上下左右 4px ずつ広げて 40px にする。隣も同じように
 * 広げるなら間を 8px、広げないなら 4px 以上空ける (狭いと、隣の部品の上に重なる)。
 */
export const HEADER_TOUCH_AREA_CLASS = "relative before:absolute before:-inset-1";
