import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { HIRATE } from "../book-test-support";
import { type BookView, goTo, openLine, setPanel, startView } from "../view";
import type { BookViewer } from "../viewer/context";
import { useAnalysisSwitch } from "./useAnalysisSwitch";

const LINE = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d", "2f2e"] };

function mount() {
    let view: BookView = startView(LINE);
    let exporting = false;
    const change = (next: BookView) => {
        view = next;
        hook.rerender();
    };
    const actions = {
        setPanel: (panel) => change(setPanel(view, panel).view),
    } as BookViewer["actions"];
    const opens: boolean[] = [];
    const hook = renderHook(() => {
        const analysis = useAnalysisSwitch({ view, actions }, exporting);
        opens.push(analysis.open);
        return analysis;
    });
    return {
        /** 描画のたびに返した `open`。途中の描画も含む。 */
        opens,
        now: () => hook.result.current,
        run: (action: "start" | "stop" | "fail") => act(() => hook.result.current[action]()),
        goTo: (ply: number) => act(() => change(goTo(view, ply, LINE.moves).view)),
        openOther: () =>
            act(() => change(openLine(view, { ...LINE, moves: ["7g7f"] }, "kifu").view)),
        show: (panel: BookView["panel"]) => act(() => change(setPanel(view, panel).view)),
        close: () => act(() => change(setPanel(view, "moves").view)),
        export(running: boolean) {
            exporting = running;
            hook.rerender();
        },
    };
}

it("始めたら、手を進めても別の手順を開いても読み続け、欄を閉じたら止まる", () => {
    const analysis = mount();
    analysis.run("start");
    analysis.goTo(2);
    analysis.openOther();
    expect(analysis.now().reading).toBe(true);
    analysis.close();
    analysis.run("start");
    analysis.run("stop");
    analysis.goTo(3);
    expect(analysis.now().reading).toBe(false);
});

it("足した手の一覧を開いている間は休み、どの描画でも閉じていると返さない", () => {
    const analysis = mount();
    analysis.run("start");
    analysis.opens.length = 0;
    analysis.show("added");
    expect(analysis.now().reading).toBe(false);
    analysis.close();
    expect(analysis.now().reading).toBe(true);
    expect(analysis.opens).not.toContain(false);
    analysis.show("cut");
    expect(analysis.now()).toMatchObject({ reading: false, open: false });
});

it("書き出しの間は休み、終わったら続きを読む。間に止めたら始めない", () => {
    const analysis = mount();
    analysis.run("start");
    analysis.export(true);
    expect(analysis.now().reading).toBe(false);
    analysis.export(false);
    expect(analysis.now().reading).toBe(true);
    analysis.export(true);
    analysis.run("stop");
    analysis.export(false);
    expect(analysis.now().reading).toBe(false);
});

it("読めずに止まったことは、やり直すか欄を閉じるまで覚えておく", () => {
    const analysis = mount();
    analysis.run("start");
    analysis.run("fail");
    expect(analysis.now()).toMatchObject({ reading: false, failed: true });
    analysis.run("start");
    expect(analysis.now()).toMatchObject({ reading: true, failed: false });
    analysis.run("fail");
    analysis.close();
    expect(analysis.now().failed).toBe(false);
});
