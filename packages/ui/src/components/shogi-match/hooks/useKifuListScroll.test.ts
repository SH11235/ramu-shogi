// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useKifuListScroll } from "./useKifuListScroll";

it("開始局面へ戻ると、棋譜欄の先頭に初手が見える", () => {
    const { result, rerender } = renderHook(
        ({ ply }) => useKifuListScroll({ viewMode: "main", currentPly: ply, moveCount: 202 }),
        { initialProps: { ply: 202 } },
    );
    const list = document.createElement("div");
    list.scrollTop = 4300;
    result.current.listRef.current = list;

    rerender({ ply: 0 });

    expect(list.scrollTop).toBe(0);
});
