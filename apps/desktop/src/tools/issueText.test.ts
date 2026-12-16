import { describe, expect, it } from "vitest";
import { deferredText, groupIssues, phaseLabel, warningViews } from "./issueText";
import { testArg } from "./testSupport";

const records = testArg("records_per_file", { value: { kind: "int" } });
const bytes = testArg("bytes_per_file");
const input = testArg("input", { ui: { role: "input_file" } });
const many = ["byoyomi", "btime", "binc", "depth", "nodes"].map((id) => testArg(id));
const args = [records, bytes, input, ...many];

describe("groupIssues", () => {
    it("種類と引数のラベルから画面の文を作り、ツールの文は補足に回す", () => {
        const grouped = groupIssues(
            [
                {
                    code: "invalid_value",
                    args: ["records_per_file"],
                    message: "invalid value 'abc' for --records-per-file",
                },
                { code: "input_not_found", args: ["input"], message: "input not found: /x" },
                {
                    code: "conflict",
                    args: ["records_per_file", "bytes_per_file"],
                    message: "cannot be used together",
                },
            ],
            args,
            "split_psv",
        );
        expect(grouped.byArg.get("records_per_file")?.map((issue) => issue.text)).toEqual([
            "「1 ファイルの局面数」は整数で入れます。",
            "「1 ファイルの局面数」と「1 ファイルの大きさ」は同時に指定できません。",
        ]);
        expect(grouped.byArg.get("input")?.[0]).toMatchObject({
            text: "「入力ファイル」に指定した入力が見つかりません。",
            detail: "input not found: /x",
        });
        expect(grouped.all).toHaveLength(3);
    });

    it("多くの引数にまたがるエラーは、欄ごとに繰り返さず確認の欄にだけ出す", () => {
        const grouped = groupIssues(
            [
                {
                    code: "invalid_value",
                    args: many.map((arg) => arg.id),
                    message: "時間管理を指定してください",
                },
            ],
            args,
            "unknown_tool",
        );
        expect(grouped.byArg.size).toBe(0);
        expect(grouped.all[0].text).toBe(
            "「--byoyomi」、「--btime」、「--binc」ほか 2 項目の指定を確かめてください。",
        );
        expect(grouped.all[0].argIds[0]).toBe("byoyomi");
    });

    it("知らない種類・画面に無い引数のエラーは、ツールの文をそのまま出す", () => {
        const grouped = groupIssues(
            [
                { code: "new_code", args: ["input"], message: "何かが違います" },
                { code: "missing", args: ["job_status_file"], message: "画面に無い引数" },
                { code: "other", args: [], message: "全体の問題" },
            ],
            args,
            "split_psv",
        );
        expect(grouped.all.map((issue) => [issue.text, issue.detail])).toEqual([
            ["何かが違います", null],
            ["画面に無い引数", null],
            ["全体の問題", null],
        ]);
        expect(grouped.byArg.get("input")?.[0].text).toBe("何かが違います");
    });

    it("同じ文のエラーが 2 件あっても、鍵が重ならない", () => {
        const issue = { code: "other", args: [], message: "同じ文" };
        const keys = groupIssues([issue, issue], args, "split_psv").all.map((view) => view.key);
        expect(new Set(keys).size).toBe(2);
    });
});

describe("注意・後で確かめること・段の名前", () => {
    it("知っている種類だけ画面の文にし、ほかはツールの文をそのまま出す", () => {
        const views = warningViews([
            { code: "memory", args: [], message: "入力 120 GB を全部メモリに載せます" },
            { code: "disk", args: [], message: "同じディスクです" },
        ]);
        expect(views.map((view) => [view.text, view.detail])).toEqual([
            ["メモリを多く使う設定です。", "入力 120 GB を全部メモリに載せます"],
            ["同じディスクです", null],
        ]);
        expect(deferredText({ code: "nnue_format", message: "tool text" })).toBe("評価関数の形式");
        expect(deferredText({ code: "new_check", message: "tool text" })).toBe("tool text");
    });

    it("段の id を知っていれば画面の文言、知らなければ label をそのまま出す", () => {
        expect(phaseLabel({ id: "play", label: "Playing games" })).toBe("対局中");
        expect(phaseLabel({ id: "merge", label: "結合" })).toBe("結合");
    });
});
