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
    // 12 ツールが検証で実際に出す注意の code と、そのときのツールの文。
    const toolWarnings: [string, string[], string, string][] = [
        [
            "trailing_bytes",
            ["input"],
            "入力の大きさ (41 バイト) がレコード長 40 の倍数ではありません",
            "半端なデータ",
        ],
        [
            "memory",
            ["chunk_size"],
            "入力 120 GB を全部メモリに載せます",
            "メモリを多く使う設定です。",
        ],
        [
            "ignored_arg",
            ["stats_only"],
            "--stats-only では --output に書きません",
            "今の設定では使われません",
        ],
        [
            "ignored_option",
            ["usi_options"],
            "ツールの中のエンジンは EnteringKingRule を使わず",
            "27 点法",
        ],
        ["empty_input", ["input"], "完全なレコードが 0 件のため", "局面が 1 つもありません"],
        [
            "score_range",
            ["score_abs_max", "score_clip"],
            "--score-abs-max (100) が",
            "評価値の上限",
        ],
        [
            "default_time_control",
            ["byoyomi"],
            "探索の制限が無いので、秒読み 1000 ms",
            "秒読み 1 秒",
        ],
        [
            "usi_model_not_explicit",
            ["usi_options"],
            "USI オプションに評価関数の指定 (EvalFile・EvalDir など) が無いので",
            "評価関数の指定が無い",
        ],
        ["default_out_dir", ["out_dir"], "--out-dir が無いので", "出力先が無いので"],
        [
            "outputs_truncated",
            ["input"],
            "plan.outputs にファイルごとの出力を載せるのは",
            "先頭の 1000 件",
        ],
        [
            "deletes_input",
            ["delete_input"],
            "各ファイルの処理が終わるたびに入力を消します",
            "入力を消す設定",
        ],
    ];

    it("ツールが出す注意の code は全部、画面の文だけにする (ツールの文を出さない)", () => {
        const codes = new Set(toolWarnings.map(([code]) => code));
        expect(codes.size).toBe(11);
        for (const [code, argIds, message, expected] of toolWarnings) {
            const [view] = warningViews([{ code, args: argIds, message }], args, "split_psv");
            expect([code, view.detail]).toEqual([code, null]);
            expect(view.text).toContain(expected);
            expect(view.text).not.toContain(message);
        }
    });

    it("使われない項目の注意は、画面にある引数のラベルで言う", () => {
        const [known] = warningViews(
            [{ code: "ignored_arg", args: ["records_per_file"], message: "x" }],
            args,
            "split_psv",
        );
        expect(known.text).toBe("「1 ファイルの局面数」は、今の設定では使われません。");
        expect(known.argIds).toEqual(["records_per_file"]);
        const [unknown] = warningViews([{ code: "ignored_arg", args: ["sprt"], message: "x" }]);
        expect(unknown.text).toBe("一部の項目は、今の設定では使われません。");
    });

    it("同じ code の 2 つの注意 (生成の ignored_option) を、関係する引数で見分ける", () => {
        const views = warningViews(
            [
                {
                    code: "ignored_option",
                    args: ["usi_options", "usi_options_black"],
                    message: "a",
                },
                {
                    code: "ignored_option",
                    args: ["random_startpos", "startpos_no_repeat"],
                    message: "b",
                },
            ],
            [testArg("random_startpos"), testArg("startpos_no_repeat")],
            "gensfen",
        );
        expect(views[0].text).toContain("入玉の規則は使われず");
        expect(views[1].text).toContain("今の設定では使われません");
        expect(views[1].text).not.toContain("入玉");
    });

    it("知らない code は「ツールからの知らせ」として、ツールの文を補足に出す", () => {
        const views = warningViews([{ code: "disk", args: [], message: "同じディスクです" }]);
        expect(views.map((view) => [view.text, view.detail])).toEqual([
            ["ツールからの知らせ", "同じディスクです"],
        ]);
    });

    it("後で確かめることは、知っている code だけ画面の文にする", () => {
        const known = [
            "engine_startup",
            "nnue_format",
            "output_lock",
            "chunk_memory",
            "nps_floor",
            "log_content",
            "psv_content",
            "progress_coeff",
            "pending_finalization",
            "resume_fingerprint",
            "onnx_runtime",
            "resume_marker",
        ];
        for (const code of known) {
            expect([code, deferredText({ code, message: "tool text" })]).not.toEqual([
                code,
                "tool text",
            ]);
        }
        expect(deferredText({ code: "nnue_format", message: "tool text" })).toBe("評価関数の形式");
        expect(deferredText({ code: "new_check", message: "tool text" })).toBe("tool text");
    });

    it("12 ツールの段の id 19 個は全部画面の文言にし、知らない id は label をそのまま出す", () => {
        const ids = [
            "nps_bench",
            "preflight",
            "play",
            "parse",
            "sprt",
            "generate",
            "rescore",
            "read",
            "shuffle",
            "write",
            "distribute",
            "split",
            "merge",
            "validate",
            "profile",
            "filter",
            "dedup",
            "load_nnue",
            "process",
        ];
        expect(new Set(ids).size).toBe(19);
        for (const id of ids) {
            expect([id, phaseLabel({ id, label: "TOOL LABEL" })]).not.toEqual([id, "TOOL LABEL"]);
        }
        expect(phaseLabel({ id: "play", label: "Playing games" })).toBe("対局中");
        expect(phaseLabel({ id: "merge", label: "結合" })).toBe("結合中");
        expect(phaseLabel({ id: "new_phase", label: "新しい段" })).toBe("新しい段");
    });
});
