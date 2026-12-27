import { describe, expect, it } from "vitest";
import type { SavedEngineOptions } from "./matchModel";
import {
    registeredEngineIds,
    withoutAddedEngineOptions,
    withSavedEngineOptions,
} from "./savedEngineArgs";
import { testArg } from "./testSupport";

const saved = new Map<string, SavedEngineOptions>([
    [
        "reg-a",
        {
            engineDir: "/engines/a",
            options: [
                { name: "Threads", value: 8, isPath: false },
                { name: "EvalDir", value: "eval", isPath: true },
                { name: "BookFile", value: "no_book", isPath: false },
            ],
        },
    ],
]);

const tournamentArgs = [
    testArg("engines", { value: { repeatable: true }, ui: { role: "engine_executable" } }),
    testArg("engine_usi_options", {
        value: { repeatable: true },
        ui: { role: "indexed_usi_option" },
    }),
    testArg("threads"),
];

describe("withSavedEngineOptions", () => {
    it("登録済みのエンジンの保存済みのオプションを、対局者の番号つきで足す", () => {
        const values = { engines: ["engine:bundled", "engine:reg-a"] };
        expect(registeredEngineIds(values, tournamentArgs)).toEqual(["reg-a"]);
        const built = withSavedEngineOptions(values, tournamentArgs, saved);
        expect(built.values.engine_usi_options).toEqual([
            "1:EvalDir=/engines/a/eval",
            "1:BookFile=no_book",
        ]);
        expect(built).toMatchObject({ loading: false, invalid: false });
    });

    it("利用者が書いた分は後ろに置く (ツールは後に書いた同じ名前を優先する)", () => {
        const built = withSavedEngineOptions(
            { engines: ["engine:reg-a"], engine_usi_options: ["0:BookFile=user_book.db"] },
            tournamentArgs,
            saved,
        );
        expect(built.values.engine_usi_options).toEqual([
            "0:EvalDir=/engines/a/eval",
            "0:BookFile=no_book",
            "0:BookFile=user_book.db",
        ]);
        expect(built.added).toEqual({
            engine_usi_options: ["0:EvalDir=/engines/a/eval", "0:BookFile=no_book"],
        });
    });

    it("エンジンを 1 つだけ取るツールでは、共通の USI オプションに足す", () => {
        const args = [
            testArg("engine", { ui: { role: "engine_executable" } }),
            testArg("usi_options", { value: { repeatable: true }, ui: { role: "usi_option" } }),
        ];
        const built = withSavedEngineOptions({ engine: "engine:reg-a" }, args, saved);
        expect(built.values.usi_options).toEqual([
            "Threads=8",
            "EvalDir=/engines/a/eval",
            "BookFile=no_book",
        ]);
    });

    it("まだ読めていないエンジンがあれば、待つように伝える", () => {
        const built = withSavedEngineOptions({ engines: ["engine:reg-b"] }, tournamentArgs, saved);
        expect(built.loading).toBe(true);
        expect(built.values.engine_usi_options).toBeUndefined();
    });
});

describe("withoutAddedEngineOptions", () => {
    it("記録した足した分だけを外し、同じ名前でも利用者が書いた分は残す", () => {
        const added = { engine_usi_options: ["0:EvalDir=/engines/a/eval"] };
        expect(
            withoutAddedEngineOptions(
                {
                    engines: ["engine:reg-a"],
                    engine_usi_options: ["0:EvalDir=/engines/a/eval", "0:BookFile=custom.db"],
                },
                added,
            ),
        ).toEqual({ engines: ["engine:reg-a"], engine_usi_options: ["0:BookFile=custom.db"] });
    });

    it("全部が足した分なら欄ごと外し、何も足していなければそのまま返す", () => {
        const values = { engine: "engine:reg-a", usi_option: ["EvalDir=/engines/a/eval"] };
        expect(
            withoutAddedEngineOptions(values, { usi_option: ["EvalDir=/engines/a/eval"] }),
        ).toEqual({ engine: "engine:reg-a" });
        expect(withoutAddedEngineOptions(values, {})).toEqual(values);
    });

    it("記録と値の先頭が食い違えば、どれが足した分か分からないので、値に手を付けない", () => {
        const values = {
            engine_usi_options: ["0:BookFile=custom.db", "0:EvalDir=/engines/a/eval"],
        };
        expect(
            withoutAddedEngineOptions(values, {
                engine_usi_options: ["0:EvalDir=/engines/a/eval"],
            }),
        ).toEqual(values);
    });
});
