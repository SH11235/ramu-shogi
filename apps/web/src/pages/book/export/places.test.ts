import { describe, expect, it } from "vitest";
import { choosePlace, type PlaceConditions } from "./places";

const PC: PlaceConditions = {
    handheld: false,
    sample: false,
    addedMoves: 5,
    failure: null,
    chosen: null,
};
const PHONE: PlaceConditions = { ...PC, handheld: true };

describe("choosePlace", () => {
    it("PC ではコマンド、指で使う端末では PC で続ける行を、このブラウザの次に出す", () => {
        expect(choosePlace(PC)).toEqual({
            places: ["browser", "command"],
            selected: "browser",
            browserEnabled: true,
        });
        expect(choosePlace(PHONE).places).toEqual(["browser", "save"]);
    });

    it.each([
        ["tooLittleMemory", true],
        ["tooLittleStorage", false],
        ["noOpfs", false],
    ] as const)("%s なら、できる行を選んだ状態にする", (code, browserEnabled) => {
        const failure = { code };
        // 前に選んだ行が、できない行のままにならない。
        expect(choosePlace({ ...PC, failure })).toMatchObject({
            selected: "command",
            browserEnabled,
        });
        expect(choosePlace({ ...PHONE, failure })).toMatchObject({
            selected: "save",
            browserEnabled,
        });
    });

    it("メモリが足りなくても、このブラウザを選び直してもう一度試せる", () => {
        const failure = { code: "tooLittleMemory" } as const;
        expect(choosePlace({ ...PC, failure, chosen: "browser" }).selected).toBe("browser");
    });

    it("保存する足した手が無い端末では、行き止まりにせずコマンドを出す", () => {
        const failure = { code: "noOpfs" } as const;
        expect(choosePlace({ ...PHONE, addedMoves: 0, failure })).toMatchObject({
            places: ["browser", "command"],
            selected: "command",
        });
    });

    it("見本の定跡は元のファイルが手元に無いので、コマンドを出さない", () => {
        const sample = { ...PC, sample: true };
        expect(choosePlace(sample).places).toEqual(["browser"]);
        const failure = { code: "noOpfs" } as const;
        // 手元に残すだけなので、続きをする場所のようには並べない。
        expect(choosePlace({ ...sample, failure })).toMatchObject({
            places: ["browser"],
            selected: "save",
        });
    });
});
