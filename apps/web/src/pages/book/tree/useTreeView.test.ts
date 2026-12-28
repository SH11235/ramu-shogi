import { act, cleanup, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { walkLine } from "../positions";
import { sampleLine } from "../sample";
import { type BookView, choose, goBack, goTo, openLine, startView } from "../view";
import type { ViewerPosition } from "../viewer/context";
import { useTreeView } from "./useTreeView";

const FIRST = startView(sampleLine("yagura"));
const SIMILAR = openLine(FIRST, sampleLine("aigakari"), "similar").view;

function setUp(view: BookView, id = "sample") {
    const { result, rerender } = renderHook((view: BookView) => useTreeView(id, view), {
        initialProps: view,
    });
    return { tree: result, rerender };
}

it("新しく開いたものは表から始め、戻ると、ツリーで見ていた所はツリーのまま出る", () => {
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

it("手を進めても分かれても、ツリーのまま見る", () => {
    const { tree, rerender } = setUp(FIRST);
    act(() => tree.current.show("tree"));
    const back = goTo(FIRST, 0, FIRST.line.moves).view;
    rerender(back);
    expect(tree.current.shown).toBe("tree");
    rerender(choose(back, "1g1f", FIRST.line.moves).view);
    expect(tree.current.shown).toBe("tree");
});

it("読み込み直してもツリーのまま見せ、画面を離れてから開き直すと表から始める", () => {
    const { tree } = setUp(FIRST);
    act(() => tree.current.show("tree"));
    expect(setUp(FIRST).tree.current.shown).toBe("tree");
    cleanup();
    expect(setUp(FIRST).tree.current.shown).toBe("table");
});

it("別の定跡を開いたら、同じ局面でも表から始める", () => {
    const { tree } = setUp(FIRST);
    act(() => tree.current.show("tree"));
    expect(setUp(FIRST, "mine").tree.current.shown).toBe("table");
});

it("別の手に替えた後も、元の手から先で通った手を覚えている", () => {
    const { tree, rerender } = setUp(FIRST);
    const { moves } = FIRST.line;
    const at = moves.length - 4;
    const line = walkLine(FIRST.line) as ViewerPosition[];
    const other = choose(goTo(FIRST, at, moves).view, "9g9f", moves).view;
    rerender(goTo(FIRST, at, moves).view);
    rerender(other);
    expect(tree.current.restOf(line, at, moves[at])).toEqual(moves.slice(at + 1));
    expect(tree.current.restOf(line, at, "9g9f")).toEqual([]);
    expect(tree.current.restOf(line, at, "1g1f")).toEqual([]);
});
