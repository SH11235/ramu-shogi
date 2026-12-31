/**
 * 詰将棋の盤を置く欄。マスの大きさは、幅（左右の余白と盤の外の数字で 65px）と高さの両方に収まる大きさにする。
 * 高さの 9.9 は盤の 9 マスと持ち駒の行の 0.9 マスで、そのほかに要る高さは画面ごとに `--tsume-rest` で渡す。
 * 盤が小さい画面でも、手数や持ち駒の行が文の長さで広がって盤を動かさないように、欄の幅も式で決める。
 */
export const TSUME_FRAME_CLASS =
    "flex w-[max(calc(var(--shogi-cell-size)*9+31px),min(100vw-32px,343px))] flex-col [--shogi-cell-size:clamp(26px,min((100vw-65px)/9,(100svh-var(--tsume-rest))/9.9),64px)] landscape-phone:contents landscape-phone:[--shogi-cell-size:min((50vw-16px)/9,(100svh-80px)/9)]";

/**
 * 横に倒したスマートフォンで、盤を左の列、ほかの行を右の列に積む親の並び。間の要素は `contents` にして、
 * 盤と各行をこの並びへじかに置く。
 */
export const TSUME_LANDSCAPE_GRID_CLASS =
    "landscape-phone:grid landscape-phone:grid-cols-[auto_minmax(0,1fr)] landscape-phone:grid-rows-[auto_auto_auto_auto_1fr] landscape-phone:content-start landscape-phone:gap-x-4 landscape-phone:gap-y-2";

/** 盤・持ち駒の行・その下の 1 行。読み込み中も同じ場所を取り、問題が出たときに盤を動かさない */
export const TSUME_BOARD_CLASS =
    "flex justify-center landscape-phone:col-start-1 landscape-phone:row-span-5 landscape-phone:row-start-1";
export const TSUME_HAND_ROW_CLASS =
    "@container/hand flex h-[calc(var(--shogi-cell-size,48px)*0.9+16px)] items-center gap-1 pt-2 landscape-phone:col-start-2 landscape-phone:h-[calc(var(--shogi-cell-size,48px)*0.9+4px)] landscape-phone:pt-0";
export const TSUME_NOTE_ROW_CLASS = "h-9 landscape-phone:col-start-2";
