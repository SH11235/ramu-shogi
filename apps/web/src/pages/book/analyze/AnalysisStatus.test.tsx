import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HIRATE, testReading } from "../book-test-support";
import type { MoveTable } from "../moves/useMoveTable";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { AnalysisStatus } from "./AnalysisStatus";
import type { AnalysisSwitch } from "./useAnalysisSwitch";

afterEach(() => {
    cleanup();
    installSourceTranslatorForTests();
});

/** 深さ `from`〜`to` の読みを、幅 `room` に出す。`from` が無ければ、読みはまだ届いていない。 */
function show(room: number, running: boolean, from?: number, to = from ?? 0) {
    const moves = [from ?? 0, to].flatMap((depth) => testReading(HIRATE, depth, "2g2f:50").moves);
    const reading =
        from === undefined ? null : testReading(HIRATE, to, "2g2f:50", { placed: moves });
    const { container } = render(
        <BookViewerContext value={{ actions: { setPanel: vi.fn() } } as unknown as BookViewer}>
            <AnalysisStatus
                table={{ reading } as MoveTable}
                analysis={{ reading: running } as AnalysisSwitch}
                ready={false}
                room={room}
            />
        </BookViewerContext>,
    );
    const ram = container.querySelector("svg")?.parentElement;
    return { text: container.textContent, ram: ram ? Number.parseFloat(ram.style.width) : 0 };
}

it.each([
    [160, "深さ 12〜14読みを隠す"],
    [149, "深さ 12〜14隠す"],
    [130, "深さ 12〜14隠す"],
    [100, "深さ 12隠す"],
    [56, "隠す"],
])("止めた後は、幅 %i に入る「%s」を出し、ボタンを切らない", (room, text) => {
    expect(show(room, false, 12, 14).text).toBe(text);
});

it("行の深さがそろっていれば、幅 130 でも「読みを隠す」と書く", () => {
    expect(show(130, false, 16).text).toBe("深さ 16読みを隠す");
});

it("英語でも、幅 106 なら、止めた後の深さを消さない", async () => {
    setActiveTranslator(createTranslator("en", await loadCatalog("en")));
    expect(show(106, false, 12).text).toBe("Depth 12Hide");
});

it.each([
    [130, "深さ 9〜12"],
    [105, "深さ 9〜12"],
    [80, "深さ 9"],
    [56, "深さ 9"],
])("読んでいる間は、幅 %i に「%s」を出し、準備中から絵の大きさを変えない", (room, text) => {
    const waiting = show(room, true);
    cleanup();
    const shown = show(room, true, 9, 12);
    cleanup();
    expect(waiting.text).toBe("準備中");
    expect(shown.text).toBe(text);
    expect(show(room, true, 21).ram).toBe(shown.ram);
    expect(waiting.ram).toBe(shown.ram);
});
