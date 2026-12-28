import { expect, it } from "vitest";
import { HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { type CutMove, openLine, startView } from "../view";
import type { ViewerPosition } from "../viewer/context";
import { concludeRecord } from "./conclusion";
import { conclusionNote, conclusionText } from "./useConclusion";

const LINE = { start: HIRATE, startPly: 0, moves: ["2g2f", "9c9d"] };

/** 棋譜の結論と、その下に添えること。`book` は、手数ごとの候補手。 */
function tell(book: string[], cut: CutMove | null) {
    const { view } = openLine(startView({ ...LINE, moves: [] }), LINE, "kifu", { ply: 1, cut });
    const line = walkLine(LINE).map((point, i) => ({
        ...point,
        known: book[i] !== undefined,
        moves: book[i] ? [{ usi: book[i] }] : [],
    })) as unknown as ViewerPosition[];
    const conclusion = concludeRecord(line, cut);
    if (!conclusion) throw new Error("結論がまだ出ていない");
    const viewer = { view, line };
    return [
        conclusionText(conclusion, viewer, "japanese"),
        conclusionNote(conclusion, viewer, "japanese"),
    ];
}

const ILLEGAL = "3手目 ☗2五歩打 は反則";

it.each([
    ["候補手に無い手を指した", ["2g2f", "8c8d"], "2手目 ☖9四歩 からは定跡にありません"],
    ["定跡の方が先に終わっていた", ["2g2f"], "定跡は1手目 ☗2六歩 までです"],
])("%s棋譜は、外れた所を言い、反則で止めたことをその下に添える", (_, book, text) => {
    expect(tell(book, null)).toEqual([text, null]);
    expect(tell(book, { usi: "P*2e" })).toEqual([text, ILLEGAL]);
});

it("結論が反則のことを書いていれば、止めたわけを添える", () => {
    expect(tell(["2g2f", "9c9d", "2f2e"], { usi: "P*2e" })).toEqual([
        ILLEGAL,
        "持ち駒にありません。ここから先は開けません",
    ]);
});

it("手の名前にできない手で止めたら、書かれていた字を見せる", () => {
    const [text] = tell(["2g2f", "9c9d", "2f2e"], { usi: null, written: "2五?(26)" });
    expect(text).toBe("3手目「2五?(26)」は読めませんでした");
    const [missing] = tell(["2g2f", "9c9d", "2f2e"], { usi: null, written: "" });
    expect(missing).toBe("3手目は読めませんでした");
});
