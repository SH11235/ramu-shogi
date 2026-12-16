import { describe, expect, it } from "vitest";
import type { ArgSpec, ToolDescribe } from "./api";
import type { ArgUi, ArgValueSpec } from "./client";
import {
    activeArgs,
    addDraftItem,
    argBlock,
    draftToValues,
    type FormDraft,
    formSections,
    isMultiValueArg,
    isRequiredNow,
    isSupportedArg,
    modifiedCount,
    removeDraftItem,
    resetDraftValue,
    restoreDraft,
    resumeArgValues,
    setDraftFlag,
    setDraftItem,
    setDraftValue,
} from "./formModel";

function arg(
    id: string,
    overrides: Partial<Omit<ArgSpec, "value" | "ui">> & {
        value?: Partial<ArgValueSpec>;
        ui?: Partial<ArgUi>;
    } = {},
): ArgSpec {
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

function describeTool(args: ArgSpec[], resumeArgs: string[] = []): ToolDescribe {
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

    it("空の文字列は未指定にし、空白は削らずに渡す", () => {
        expect(draftToValues({ games: "" }, all)).toEqual({});
        expect(draftToValues({ games: " 400 " }, all)).toEqual({ games: " 400 " });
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
        expect(draftToValues({ engine: ["", ""] }, all)).toEqual({});
    });

    it("1 つだけ入れた値も配列で渡す", () => {
        expect(draftToValues({ engine: "engine:bundled" }, all)).toEqual({
            engine: ["engine:bundled"],
        });
    });

    it("カンマ区切りの入力 (input_list) は行に分けず、1 つの文字列で持つ", () => {
        const list = arg("data", { ui: { role: "input_list" } });
        expect(isMultiValueArg(list)).toBe(false);
        expect(draftToValues({ data: "a.psv,b.psv" }, [list])).toEqual({ data: "a.psv,b.psv" });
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
    const list = arg("input", { ui: { role: "input_list", section: "io" } });
    const withList = [...all, list];

    it("今の定義に無い引数と、型の合わない値は捨てずに知らせる", () => {
        const restored = restoreDraft(
            {
                games: "400",
                removed_option: "x",
                single_game: true,
                engine: "engine:bundled",
                native: "yes",
            },
            all,
        );
        expect(restored.draft).toEqual({
            games: "400",
            single_game: true,
            engine: ["engine:bundled"],
        });
        expect(restored.issues).toEqual([
            { argId: "removed_option", kind: "dropped", text: "x" },
            { argId: "native", kind: "mismatch", text: "yes" },
        ]);
    });

    it("戻した値は、そのまま同じ values になる", () => {
        const values = { games: "400", engine: ["a", "b"], native: false };
        expect(draftToValues(restoreDraft(values, all).draft, all)).toEqual(values);
    });

    it("カンマ区切りの入力の文字列を、分けずに 1 つの文字列のまま送る", () => {
        const values = { input: "/data/a.psv,/data/b.psv" };
        const restored = restoreDraft(values, withList);
        expect(restored.draft).toEqual(values);
        expect(draftToValues(restored.draft, withList)).toEqual(values);
    });

    it("値の前後の空白を削らない", () => {
        const values = { games: " 400", input: "/data/with space .psv " };
        expect(draftToValues(restoreDraft(values, withList).draft, withList)).toEqual(values);
    });

    it("1 つの値の欄に複数の値があれば、先頭に縮めずに知らせる", () => {
        const restored = restoreDraft({ games: ["100", "200"] }, all);
        expect(restored.draft).toEqual({});
        expect(restored.issues).toEqual([{ argId: "games", kind: "mismatch", text: "100、200" }]);
        expect(restoreDraft({ games: ["100"] }, all).draft).toEqual({ games: "100" });
    });

    it("排他の両方が明示されていれば、両方を残して検証に任せる", () => {
        const restored = restoreDraft({ games: "100", single_game: true }, all);
        expect(restored.draft).toEqual({ games: "100", single_game: true });
        expect(restored.issues).toEqual([]);
    });

    it("続きから実行の引数は、画面が付けるので知らせに入れない", () => {
        expect(restoreDraft({ resume: true }, all, ["resume"]).issues).toEqual([]);
    });
});

describe("続きから実行の引数", () => {
    const resume = arg("resume", { value: { kind: "flag", min_values: 0, max_values: 0 } });
    const describeWith = (args: ArgSpec[], mode: string, ids: string[]): ToolDescribe => ({
        schema: 1,
        tool: "gensfen",
        package_version: "0.1.0",
        build: { commit: null, features: [] },
        capabilities: {
            validate_only: true,
            job_status_file: true,
            job_stop_file: true,
            resume: { mode, args: ids },
        },
        command: {
            name: "gensfen",
            about: null,
            long_about: null,
            args,
            subcommands: [],
            subcommand_required: false,
        },
    });

    it("計画の値を、定義に照らして通す", () => {
        expect(
            resumeArgValues(
                { resume: true, games: "5" },
                describeWith([resume], "flag", ["resume"]),
            ),
        ).toEqual({ values: { resume: true }, valid: true });
    });

    it("計画に値が無い・定義に無い・使えない・型が違う引数は送らずに断る", () => {
        const invalid = { values: {}, valid: false };
        expect(resumeArgValues({}, describeWith([resume], "flag", ["resume"]))).toEqual(invalid);
        expect(resumeArgValues({ resume: true }, describeWith([], "flag", ["resume"]))).toEqual(
            invalid,
        );
        expect(
            resumeArgValues(
                { resume: true },
                describeWith([{ ...resume, available: false }], "flag", ["resume"]),
            ),
        ).toEqual(invalid);
        expect(
            resumeArgValues({ resume: "yes" }, describeWith([resume], "flag", ["resume"])),
        ).toEqual(invalid);
        expect(resumeArgValues({ resume: true }, describeWith([resume], "none", []))).toEqual(
            invalid,
        );
    });

    it("同じ引数でもう一度実行する方式では、足す引数が無くても通す", () => {
        expect(resumeArgValues({ games: "5" }, describeWith([], "rerun", []))).toEqual({
            values: {},
            valid: true,
        });
    });
});

describe("節の並び", () => {
    it("入れないと実行できない項目のある節を先頭に置く", () => {
        const seed = arg("seed", { ui: { section: "basic" } });
        const input = arg("input", { required: true, ui: { section: "io" } });
        expect(formSections([seed, input]).main.map((section) => section.id)).toEqual([
            "io",
            "basic",
        ]);
    });
});
