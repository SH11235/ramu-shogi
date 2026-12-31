import { useEffect, useState } from "react";

/**
 * メディアクエリの状態を監視するフック
 * @param query - CSS メディアクエリ文字列 (例: '(max-height: 600px)')
 * @returns マッチしているかどうか
 */
export function useMediaQuery(query: string): boolean {
    const [matches, setMatches] = useState(() => {
        if (typeof window === "undefined") return false;
        return window.matchMedia(query).matches;
    });

    useEffect(() => {
        if (typeof window === "undefined") return;

        const mql = window.matchMedia(query);

        // query変更時に初期状態を同期
        // （useState初期化はSSR対応のため、useEffectで再度設定）
        setMatches(mql.matches);

        const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
        mql.addEventListener("change", handler);

        // クリーンアップ時に正しいmqlからリスナーを削除
        return () => mql.removeEventListener("change", handler);
    }, [query]);

    return matches;
}

// 並びの切り替わる境目。CSS の側で同じ境目を使う変種（tailwind.preset.ts の landscape-phone・page-fill）と
// 値を揃える（useMediaQuery.test.ts が確かめる）。

/** 横に倒したスマートフォン。幅が 768px 以上でも、高さが足りないので PC の並びにしない。 */
export const LANDSCAPE_PHONE_QUERY =
    "(max-height: 480px) and (orientation: landscape) and (max-width: 1023px)";

/** スマートフォンの並びにする画面（幅 768px 未満と、横に倒したスマートフォン）。 */
export const MOBILE_QUERY = `(max-width: 767px), ${LANDSCAPE_PHONE_QUERY}`;

/** 一覧だけを送り、見出しと足を画面に固定する枠が入る大きさ。 */
export const PAGE_FILL_QUERY = "(min-width: 768px) and (min-height: 600px)";

/** 棋譜の一覧の左に、条件の欄を並べて出せる大きさ。これより小さい画面では、条件を下から出す面に入れる。 */
export const SIDE_FILTERS_QUERY = "(min-width: 1024px) and (min-height: 600px)";

/** AI との対局で、盤の横に操作の列が入らない幅。 */
export const PLAY_STACKED_QUERY = "(width < 1000px)";

/** オンライン対局で、盤の左右に 2 つの列が入る幅。 */
export const ONLINE_THREE_COLUMNS_QUERY = "(min-width: 1160px)";

/** オンライン対局で、盤の横に 1 つの列が入る大きさ（横に倒したスマートフォンを含む）。 */
export const ONLINE_TWO_COLUMNS_QUERY =
    "(min-width: 768px) and (max-width: 1159px) and (orientation: landscape), (max-height: 480px) and (orientation: landscape) and (min-width: 560px) and (max-width: 1159px)";

/** オンライン対局で、駒台を左右に置いた盤を幅いっぱいに出し、その上下に対局者と操作を積む大きさ。 */
export const ONLINE_TALL_QUERY =
    "(min-width: 768px) and (max-width: 1159px) and (orientation: portrait)";

/** ルームを作る画面で、設定の全部を 2 列に並べて送らずに入る大きさ。 */
export const ROOM_FORM_TWO_COLUMNS_QUERY = "(min-width: 960px) and (min-height: 481px)";

/** 棋譜を見る画面（再生・観戦・公開棋譜）で、盤の横に棋譜の列が入らない大きさ。スマートフォンの並びにする。 */
const VIEWER_STACKED_QUERY = `(width < 1000px), ${LANDSCAPE_PHONE_QUERY}`;

/** 棋譜を見る画面で、盤と棋譜の左に対局情報の列も入る幅。 */
const VIEWER_THREE_COLUMNS_QUERY = "(width >= 1280px)";

export type ViewerColumns = "stacked" | "two" | "three";

/**
 * 棋譜を見る画面の並び。"stacked" はスマートフォンの並び、"two" は盤と棋譜（対局情報は盤の上の行から開く）、
 * "three" は対局情報・盤・棋譜。
 */
export function useViewerColumns(): ViewerColumns {
    const stacked = useMediaQuery(VIEWER_STACKED_QUERY);
    const three = useMediaQuery(VIEWER_THREE_COLUMNS_QUERY);
    if (stacked) return "stacked";
    return three ? "three" : "two";
}

/** スマートフォンの並びにするか。横に倒したスマートフォンも含む。 */
export function useIsMobile(): boolean {
    return useMediaQuery(MOBILE_QUERY);
}

/** 横に倒したスマートフォンか。スマートフォンの並びの中で、盤を左・操作を右に置く分岐に使う。 */
export function useIsLandscapePhone(): boolean {
    return useMediaQuery(LANDSCAPE_PHONE_QUERY);
}
