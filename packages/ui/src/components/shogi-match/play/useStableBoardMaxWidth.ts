import { useLayoutEffect, useState } from "react";

// 盤の下の自分の帯の高さ（相手の帯と同じ 40px）と、盤との間（gap-1）。
const MY_BAR_SPACE_PX = 44;

/** 盤の下に残る高さに、自分の帯が入るか。 */
export function fitsMyBarBelowBoard(spareHeight: number): boolean {
    return spareHeight >= MY_BAR_SPACE_PX;
}

/**
 * 盤の幅のほかに要る高さ（px）。盤の幅によらないなら数、駒台のように盤と一緒に伸びるものがあるなら、
 * 盤の幅から画面全体に要る高さ（盤も含み、下端の余白は含まない）を求める式。式は幅に対して減らないこと。
 */
type BoardReserve = number | ((boardWidth: number) => number);

/** 盤の最小の幅（1 マス 26px）。これより低い画面でも、マスは押し分けられる大きさを保つ。 */
const MIN_BOARD_WIDTH_PX = 267;

interface BoardSize {
    maxWidth: number | undefined;
    spareHeight: number;
}

/**
 * 画面の高さ（svh）・下端の余白・画面の幅から、盤の幅の上限と、盤の下に残る高さを決める。
 */
export function boardSizeFor(
    height: number,
    bottomInset: number,
    viewportWidth: number,
    // 高さが 600px を超える画面では、終局後に棋譜を独立した 32px の行で出す。
    reserve: BoardReserve = height > 600 ? 331 : 299,
): BoardSize {
    const available = height - bottomInset;
    const requiredHeight =
        typeof reserve === "function" ? reserve : (boardWidth: number) => boardWidth + reserve;
    let maxWidth = MIN_BOARD_WIDTH_PX;
    // 盤は正方形なので、使える高さより広くはならない。
    while (maxWidth < available && requiredHeight(maxWidth + 1) <= available) maxWidth++;
    // 盤は欄の幅いっぱい（左右の余白 8px ずつを除く）か、上限の小さい方になる。欄が狭くても、盤は最小の幅より
    // 小さくならない。
    const boardWidth = Math.min(Math.max(MIN_BOARD_WIDTH_PX, viewportWidth - 16), maxWidth);
    return {
        maxWidth,
        spareHeight: Math.max(0, Math.floor(available - requiredHeight(boardWidth))),
    };
}

/**
 * スマホの対局画面の盤の幅の上限（px）。ブラウザのバーが出ているときの画面の高さ（svh）から、盤の外の
 * 帯・操作・余白と、下端の余白（ホームバーの分。無ければ 8px）を引く。
 *
 * iPhone ではブラウザのバーを畳む途中で下端の余白（safe-area-inset-bottom）が変わるので、CSS の calc で
 * 決めると、スクロールのたびに盤が一瞬縮む。開いたときに 1 回測り、画面の幅か svh が変わったとき（向きの変更・
 * 画面の分割など。svh はバーの出し入れでは変わらない）だけ測り直す。測れない環境では undefined（呼び出し側の
 * CSS の上限に任せる）。`reserve` は、対局画面と違う並びの画面で、盤の幅のほかに要る高さ。
 *
 * `spareHeight` は、盤が画面の幅で決まるとき（背の高い画面）に、盤の下に残る高さ（px）。測れない環境では 0。
 */
export function useStableBoardMaxWidth(reserve?: BoardReserve): BoardSize {
    const [size, setSize] = useState<BoardSize>({ maxWidth: undefined, spareHeight: 0 });

    useLayoutEffect(() => {
        let measuredWidth = -1;
        let measuredHeight = -1;
        const measure = () => {
            const probe = document.createElement("div");
            probe.style.cssText =
                "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;height:100svh;padding-bottom:max(env(safe-area-inset-bottom),8px)";
            document.body.append(probe);
            const style = getComputedStyle(probe);
            const height = Number.parseFloat(style.height);
            const bottomInset = Number.parseFloat(style.paddingBottom);
            probe.remove();
            if (!Number.isFinite(height) || height <= 0 || !Number.isFinite(bottomInset)) return;
            if (window.innerWidth === measuredWidth && height === measuredHeight) return;
            measuredWidth = window.innerWidth;
            measuredHeight = height;
            const next = boardSizeFor(height, bottomInset, window.innerWidth, reserve);
            // 式は描くたびに別の関数になりうるので、大きさが同じなら描き直さない。
            setSize((size) =>
                size.maxWidth === next.maxWidth && size.spareHeight === next.spareHeight
                    ? size
                    : next,
            );
        };
        measure();
        window.addEventListener("resize", measure);
        return () => window.removeEventListener("resize", measure);
    }, [reserve]);

    return size;
}
