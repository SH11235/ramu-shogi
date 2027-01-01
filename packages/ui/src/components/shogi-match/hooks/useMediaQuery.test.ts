import preset from "@shogi/design-system/tailwind.preset";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
    LANDSCAPE_PHONE_QUERY,
    ONLINE_TALL_QUERY,
    ONLINE_THREE_COLUMNS_QUERY,
    ONLINE_TWO_COLUMNS_QUERY,
    PAGE_FILL_QUERY,
    PLAY_STACKED_QUERY,
    SIDE_FILTERS_QUERY,
    useIsLandscapePhone,
    useIsMobile,
} from "./useMediaQuery";

const { happyDOM } = window as unknown as import("happy-dom").Window;
const initial = { width: window.innerWidth, height: window.innerHeight };

const setViewport = (width: number, height: number) => happyDOM.setViewport({ width, height });
const matches = (query: string) => window.matchMedia(query).matches;

describe("並びの境目", () => {
    afterEach(() => {
        setViewport(initial.width, initial.height);
    });

    it.each([
        [375, 812, true, false],
        [767, 1024, true, false],
        [768, 1024, false, false],
        [812, 375, true, true],
        [667, 375, true, true],
        [1023, 480, true, true],
        [1024, 480, false, false],
        [1023, 481, false, false],
        [1366, 650, false, false],
    ])("%i×%i: スマートフォンの並び=%s、横向き=%s", (width, height, mobile, landscape) => {
        setViewport(width, height);
        expect(renderHook(() => useIsMobile()).result.current).toBe(mobile);
        expect(renderHook(() => useIsLandscapePhone()).result.current).toBe(landscape);
    });

    it.each([
        [1366, 650, false, false, true, false],
        [1159, 800, false, true, false, false],
        [999, 800, true, true, false, false],
        [820, 1180, true, false, false, true],
        [767, 1024, true, false, false, false],
        [812, 375, true, true, false, false],
        [559, 360, true, false, false, false],
        [375, 812, true, false, false, false],
    ])("%i×%i: 列の数", (width, height, playStacked, onlineTwo, onlineThree, onlineTall) => {
        setViewport(width, height);
        expect(matches(PLAY_STACKED_QUERY)).toBe(playStacked);
        expect(matches(ONLINE_TWO_COLUMNS_QUERY)).toBe(onlineTwo);
        expect(matches(ONLINE_THREE_COLUMNS_QUERY)).toBe(onlineThree);
        expect(matches(ONLINE_TALL_QUERY)).toBe(onlineTall);
    });

    it.each([
        [1024, 600, true],
        [1023, 768, false],
        [1366, 599, false],
        [768, 1024, false],
    ])("%i×%i: 条件の欄を一覧の横に置く=%s。置く画面では一覧だけを送る", (width, height, side) => {
        setViewport(width, height);
        expect(matches(SIDE_FILTERS_QUERY)).toBe(side);
        if (side) expect(matches(PAGE_FILL_QUERY)).toBe(true);
    });

    it("CSS の変種は、JS と同じ境目を使う", () => {
        const variants = new Map<string, string>();
        for (const plugin of preset.plugins) {
            const handler = typeof plugin === "function" ? plugin : plugin.handler;
            handler({
                addVariant: (name: string, definition: string) => variants.set(name, definition),
                addUtilities: () => {},
                matchUtilities: () => {},
                addBase: () => {},
                theme: () => ({}),
            } as never);
        }
        expect(variants.get("landscape-phone")).toBe(`@media ${LANDSCAPE_PHONE_QUERY}`);
        expect(variants.get("page-fill")).toBe(`@media ${PAGE_FILL_QUERY}`);
    });
});
