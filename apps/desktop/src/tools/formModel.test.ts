import { describe, expect, it } from "vitest";
import {
    activeArgs,
    addDraftItem,
    argBlock,
    draftToValues,
    type FormDraft,
    formSections,
    groupIssues,
    isRequiredNow,
    isSupportedArg,
    modifiedCount,
    removeDraftItem,
    resetDraftValue,
    setDraftFlag,
    setDraftItem,
    setDraftValue,
    valuesToDraft,
} from "./formModel";
import type { ArgUi, ArgValueSpec, ToolArg, ToolDescription } from "./types";

function arg(
    id: string,
    overrides: Partial<Omit<ToolArg, "value" | "ui">> & {
        value?: Partial<ArgValueSpec>;
        ui?: Partial<ArgUi>;
    } = {},
): ToolArg {
    const { value, ui, ...rest } = overrides;
    return {
        id,
        long: id.replaceAll("_", "-"),
        short: null,
        positional: false,
        index: null,
        help: `help of ${id}`,
        long_help: null,
        required: false,
        default: null,
        conflicts_with: [],
        requires: [],
        required_unless: [],
        hidden: false,
        available: true,
        unavailable_reason: null,
        ...rest,
        value: {
            kind: "string",
            min_values: 1,
            max_values: 1,
            repeatable: false,
            default_missing: null,
            delimiter: null,
            possible_values: [],
            range: null,
            ...value,
        },
        ui: {
            role: "plain",
            file_kinds: [],
            format_hint: null,
            unit: null,
            section: "advanced",
            dangers: [],
            gui: "allowed",
            ...ui,
        },
    };
}

function describeTool(args: ToolArg[], resumeArgs: string[] = []): ToolDescription {
    return {
        schema: 1,
        tool: "sample",
        package_version: "0.1.0",
        build: { commit: null, features: [] },
        capabilities: {
            validate_only: true,
            job_status_file: true,
            job_stop_file: true,
            resume: { mode: resumeArgs.length > 0 ? "flag" : "none", args: resumeArgs },
        },
        command: {
            name: "sample",
            about: null,
            long_about: null,
            args,
            subcommands: [],
            subcommand_required: false,
        },
    };
}

const games = arg("games", {
    value: { kind: "int" },
    default: ["100"],
    conflicts_with: ["single_game"],
});
const singleGame = arg("single_game", { value: { kind: "flag", min_values: 0, max_values: 0 } });
const engines = arg("engine", { value: { repeatable: true }, required: true });
const native = arg("native", { value: { kind: "bool", min_values: 0, default_missing: "true" } });
const wtime = arg("wtime", { value: { kind: "int" }, requires: ["btime"] });
const btime = arg("btime", { value: { kind: "int" }, default: ["0"] });
const all = [games, singleGame, engines, native, wtime, btime];

describe("画面に並べる引数", () => {
    it("blocked・internal・使えない build・隠し・続きからの引数を出さない", () => {
        const description = describeTool(
            [
                arg("input"),
                arg("delete_input", { ui: { gui: "blocked" } }),
                arg("job_status_file", { ui: { gui: "internal" }, hidden: true }),
                arg("onnx_model", { available: false }),
                arg("secret", { hidden: true }),
                arg("resume", { value: { kind: "flag" } }),
            ],
            ["resume"],
        );
        expect(activeArgs(description).map((item) => item.id)).toEqual(["input"]);
    });

    it("知らない kind・role・dangers・gui の引数は並べるが、指定はさせない", () => {
        const unknownKind = arg("a", { value: { kind: "duration" } });
        const unknownRole = arg("b", { ui: { role: "gpu_device" } });
        const unknownDanger = arg("c", { ui: { dangers: ["formats_disk"] } });
        const unknownGui = arg("d", { ui: { gui: "experimental" } });
        const description = describeTool([unknownKind, unknownRole, unknownDanger, unknownGui]);
        expect(activeArgs(description)).toHaveLength(4);
        for (const item of [unknownKind, unknownRole, unknownDanger, unknownGui]) {
            expect(isSupportedArg(item)).toBe(false);
            expect(argBlock(item, {}, [item])).toEqual({ kind: "unsupported" });
        }
        const draft: FormDraft = { a: "1", b: "x", c: "y", d: "z" };
        expect(draftToValues(draft, activeArgs(description))).toEqual({});
    });

    it("節は補足定義の順に並べ、知らない節は詳細に、元に戻せない操作は末尾に集める", () => {
        const sections = formSections([
            arg("depth", { ui: { section: "search" } }),
            arg("input", { ui: { section: "io", role: "input_file" } }),
            arg("seed", { ui: { section: "basic" } }),
            arg("verbose"),
            arg("mystery", { ui: { section: "future" } }),
            arg("overwrite", {
                value: { kind: "flag" },
                ui: { section: "io", dangers: ["overwrites_output"] },
            }),
            arg("output", {
                ui: { section: "io", role: "output_file", dangers: ["overwrites_output"] },
            }),
        ]);
        expect(sections.main.map((section) => [section.id, section.args.map((a) => a.id)])).toEqual(
            [
                ["basic", ["seed"]],
                ["io", ["input", "output"]],
                ["search", ["depth"]],
            ],
        );
        expect(sections.advanced.map((a) => a.id)).toEqual(["verbose", "mystery"]);
        expect(sections.danger.map((a) => a.id)).toEqual(["overwrite"]);
    });
});

describe("未指定と明示", () => {
    it("触っていない引数は、既定値があっても values に鍵を作らない", () => {
        expect(draftToValues({}, all)).toEqual({});
        expect(modifiedCount({}, all)).toBe(0);
    });

    it("既定値と同じ値を入れても、鍵があれば明示として渡す", () => {
        const values = draftToValues(setDraftValue({}, "games", "100"), all);
        expect(values).toEqual({ games: "100" });
        expect(modifiedCount(values, all)).toBe(1);
    });

    it("「既定に戻す」は鍵ごと消す", () => {
        const draft = resetDraftValue(setDraftValue({}, "games", "400"), "games");
        expect("games" in draft).toBe(false);
        expect(draftToValues(draft, all)).toEqual({});
    });

    it("空の文字列と空白だけの値は未指定にする", () => {
        expect(draftToValues({ games: "" }, all)).toEqual({});
        expect(draftToValues({ games: "   " }, all)).toEqual({});
        expect(draftToValues({ games: " 400 " }, all)).toEqual({ games: "400" });
    });

    it("フラグはオフにすると false を持たずに未指定へ戻る", () => {
        const on = setDraftFlag({}, "single_game", true);
        expect(draftToValues(on, all)).toEqual({ single_game: true });
        const off = setDraftFlag(on, "single_game", false);
        expect("single_game" in off).toBe(false);
        expect(draftToValues({ single_game: false }, all)).toEqual({});
    });

    it("値を取る真偽値は、未指定・true・false の 3 つを区別する", () => {
        expect(draftToValues({}, all).native).toBeUndefined();
        expect(draftToValues({ native: true }, all)).toEqual({ native: true });
        expect(draftToValues({ native: false }, all)).toEqual({ native: false });
    });

    it("数は入力した文字のまま渡す", () => {
        expect(draftToValues({ games: "1000000" }, all)).toEqual({ games: "1000000" });
    });
});

describe("複数の値", () => {
    it("足した行は順番を保ち、空の行は送らない", () => {
        let draft = addDraftItem({}, "engine");
        draft = setDraftItem(draft, "engine", 0, "engine:bundled");
        draft = addDraftItem(draft, "engine");
        expect(draft.engine).toEqual(["engine:bundled", ""]);
        expect(draftToValues(draft, all)).toEqual({ engine: ["engine:bundled"] });
        draft = setDraftItem(draft, "engine", 1, "engine:reg-1");
        expect(draftToValues(draft, all)).toEqual({ engine: ["engine:bundled", "engine:reg-1"] });
    });

    it("外すと詰め、最後の 1 つを外すと未指定に戻る", () => {
        const draft: FormDraft = { engine: ["a", "b", "c"] };
        const removed = removeDraftItem(draft, "engine", 1);
        expect(removed.engine).toEqual(["a", "c"]);
        const emptied = removeDraftItem(removeDraftItem(removed, "engine", 0), "engine", 0);
        expect("engine" in emptied).toBe(false);
    });

    it("空の行だけの配列は鍵ごと落とす", () => {
        expect(draftToValues({ engine: ["", " "] }, all)).toEqual({});
    });

    it("1 つだけ入れた値も配列で渡す", () => {
        expect(draftToValues({ engine: "engine:bundled" }, all)).toEqual({
            engine: ["engine:bundled"],
        });
    });

    it("カンマ区切りの入力 (input_list) は行で持つ", () => {
        const list = arg("data", { ui: { role: "input_list" } });
        expect(draftToValues({ data: ["a.psv", "b.psv"] }, [list])).toEqual({
            data: ["a.psv", "b.psv"],
        });
    });
});

describe("排他と前提", () => {
    it("排他の相手が明示されているときだけ無効にする", () => {
        expect(argBlock(singleGame, {}, all)).toBeNull();
        expect(argBlock(singleGame, { games: "400" }, all)).toEqual({
            kind: "conflict",
            otherId: "games",
        });
    });

    it("排他は片側にしか書かれていなくても両側に効く", () => {
        expect(argBlock(games, { single_game: true }, all)).toEqual({
            kind: "conflict",
            otherId: "single_game",
        });
    });

    it("相手が既定値を見せているだけでは無効にしない", () => {
        expect(games.default).toEqual(["100"]);
        expect(argBlock(singleGame, {}, all)).toBeNull();
    });

    it("両方が明示されているときは、消せるようにどちらも無効にしない", () => {
        const values = { games: "400", single_game: true };
        expect(argBlock(games, values, all)).toBeNull();
        expect(argBlock(singleGame, values, all)).toBeNull();
    });

    it("前提の引数が未指定なら無効にし、指定されたら使える", () => {
        expect(argBlock(wtime, {}, all)).toEqual({ kind: "requires", otherId: "btime" });
        expect(argBlock(wtime, { btime: "60000" }, all)).toBeNull();
    });

    it("required_unless の相手が明示されていれば必須でなくなる", () => {
        const input = arg("input", { required_unless: ["input_dir"] });
        expect(isRequiredNow(input, {})).toBe(true);
        expect(isRequiredNow(input, { input_dir: "/data" })).toBe(false);
        expect(isRequiredNow(engines, {})).toBe(true);
        expect(isRequiredNow(games, {})).toBe(false);
    });
});

describe("保存した値を戻す", () => {
    it("今の定義に無い引数と、型の合わない値を捨てる", () => {
        const draft = valuesToDraft(
            {
                games: "400",
                removed_option: "x",
                single_game: true,
                engine: "engine:bundled",
                native: "yes",
            },
            all,
        );
        expect(draft).toEqual({ games: "400", single_game: true, engine: ["engine:bundled"] });
    });

    it("戻した値は、そのまま同じ values になる", () => {
        const values = { games: "400", engine: ["a", "b"], native: false };
        expect(draftToValues(valuesToDraft(values, all), all)).toEqual(values);
    });
});

describe("検証の結果の割り当て", () => {
    it("引数に結び付くものは欄へ、結び付かないものは確認の欄へ", () => {
        const grouped = groupIssues(
            [
                { code: "conflict", args: ["games", "single_game"], message: "排他" },
                { code: "other", args: [], message: "全体の問題" },
                { code: "missing", args: ["job_status_file"], message: "画面に無い引数" },
                { code: "invalid_value", args: ["games"], message: "数ではない" },
            ],
            all,
        );
        expect(grouped.byArg.get("games")).toEqual(["排他", "数ではない"]);
        expect(grouped.byArg.get("single_game")).toEqual(["排他"]);
        expect(grouped.general).toEqual(["全体の問題", "画面に無い引数"]);
    });
});
