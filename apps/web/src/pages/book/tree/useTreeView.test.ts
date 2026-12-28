import { act, cleanup, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { sampleLine } from "../sample";
import { type BookView, choose, goBack, goTo, openLine, startView } from "../view";
import { useTreeView } from "./useTreeView";

const FIRST = startView(sampleLine("yagura"));
const SIMILAR = openLine(FIRST, sampleLine("aigakari"), "similar").view;

function setUp(view: BookView) {
    const { result, rerender } = renderHook(
        (shown: BookView) => useTreeView(shown.line.start, shown),
        { initialProps: view },
    );
    return { tree: result, rerender };
}

it("新しく開いたものは表から始め、戻ると、木で見ていた所は木のまま出る", () => {
    const { tree, rerender } = setUp(FIRST);
    expect(tree.current.shown).toBe("table");
    act(() => tree.current.show("tree"));
    rerender(SIMILAR);
    expect(tree.current.shown).toBe("table");
    act(() => tree.current.show("tree"));
    act(() => tree.current.show("table"));
    rerender(goBack(SIMILAR).view);
    expect(tree.current.shown).toBe("tree");
});

it("手を進めても分かれても、木のまま見る", () => {
    const { tree, rerender } = setUp(FIRST);
    act(() => tree.current.show("tree"));
    const back = goTo(FIRST, 0, FIRST.line.moves).view;
    rerender(back);
    expect(tree.current.shown).toBe("tree");
    rerender(choose(back, "1g1f", FIRST.line.moves).view);
    expect(tree.current.shown).toBe("tree");
});

it("読み込み直しても木のまま見せ、画面を離れてから開き直すと表から始める", () => {
    const { tree } = setUp(FIRST);
    act(() => tree.current.show("tree"));
    expect(setUp(FIRST).tree.current.shown).toBe("tree");
    cleanup();
    expect(setUp(FIRST).tree.current.shown).toBe("table");
});
