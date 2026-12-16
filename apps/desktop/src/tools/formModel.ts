import type { ArgSpec, ToolDescribe, ToolValues } from "./api";
import type { ToolValue } from "./client";

const KNOWN_KINDS = new Set(["flag", "bool", "int", "float", "string", "path", "enum"]);
const KNOWN_ROLES = new Set([
    "plain",
    "input_file",
    "input_dir",
    "input_path",
    "input_list",
    "output_file",
    "output_dir",
    "output_prefix",
    "temp_dir",
    "engine_executable",
    "nnue_file",
    "progress_coeff_file",
    "startpos_file",
    "params_file",
    "onnx_model",
    "usi_option",
    "indexed_usi_option",
    "indexed_path",
    "indexed_value",
]);
const KNOWN_DANGERS = new Set([
    "overwrites_output",
    "truncates_output",
    "memory_grows_with_input",
    "loads_all_into_memory",
]);
/** 実行すると元に戻せない種類。該当する引数は「元に戻せない操作」の節に集める。 */
const IRREVERSIBLE_DANGERS = new Set(["overwrites_output", "truncates_output"]);
const PATH_ROLES = new Set([
    "input_file",
    "input_dir",
    "input_path",
    "input_list",
    "output_file",
    "output_dir",
    "output_prefix",
    "temp_dir",
]);

const MAIN_SECTIONS = ["basic", "io", "engine", "time", "search", "output"] as const;

/**
 * 画面に並べる引数。`blocked`・`internal`・この build で使えないもの・隠しの引数は出さない。
 * 続きから実行のための引数は、画面が自分で付けるので並べない。
 */
export function activeArgs(description: ToolDescribe): ArgSpec[] {
    const resumeArgs = new Set(description.capabilities.resume.args);
    return description.command.args.filter(
        (arg) =>
            arg.ui.gui !== "blocked" &&
            arg.ui.gui !== "internal" &&
            arg.available &&
            !arg.hidden &&
            !resumeArgs.has(arg.id),
    );
}

/** 知らない `kind`・`role`・`dangers`・`gui` を持つ引数は、並べるが指定はさせない。 */
export function isSupportedArg(arg: ArgSpec): boolean {
    return (
        arg.ui.gui === "allowed" &&
        KNOWN_KINDS.has(arg.value.kind) &&
        KNOWN_ROLES.has(arg.ui.role) &&
        arg.ui.dangers.every((danger) => KNOWN_DANGERS.has(danger))
    );
}

export function isMultiValueArg(arg: ArgSpec): boolean {
    if (arg.value.kind === "flag" || arg.value.kind === "bool") return false;
    return (
        arg.value.repeatable ||
        arg.value.max_values === null ||
        arg.value.max_values > 1 ||
        arg.value.delimiter !== null
    );
}

/** ツールが自前でカンマ区切り・glob を解く引数。1 つの文字列のまま受け渡す。 */
function isInputListArg(arg: ArgSpec): boolean {
    return arg.ui.role === "input_list";
}

function isIrreversibleArg(arg: ArgSpec): boolean {
    return (
        !PATH_ROLES.has(arg.ui.role) &&
        arg.ui.dangers.some((danger) => IRREVERSIBLE_DANGERS.has(danger))
    );
}

function isRequiredByDefinition(arg: ArgSpec): boolean {
    return arg.required || arg.required_unless.length > 0;
}

export interface FormSections {
    /** 常に開いている節 (補足定義の `section` の順)。 */
    main: { id: string; args: ArgSpec[] }[];
    /** 「詳細」に畳む引数。知らない `section` もここに入れる。 */
    advanced: ArgSpec[];
    danger: ArgSpec[];
}

export function formSections(args: readonly ArgSpec[]): FormSections {
    const danger = args.filter(isIrreversibleArg);
    const rest = args.filter((arg) => !isIrreversibleArg(arg));
    const sections = MAIN_SECTIONS.map((id) => ({
        id,
        args: rest.filter((arg) => arg.ui.section === id),
    })).filter((section) => section.args.length > 0);
    // 入れないと実行できない項目のある節を先頭へ送る (最初にやることを最初に見せる)。
    const main = [
        ...sections.filter((section) => section.args.some(isRequiredByDefinition)),
        ...sections.filter((section) => !section.args.some(isRequiredByDefinition)),
    ];
    const mainIds = new Set<string>(MAIN_SECTIONS);
    return { main, advanced: rest.filter((arg) => !mainIds.has(arg.ui.section)), danger };
}

/**
 * フォームが持つ入力中の値。空の欄 (足したばかりの行など) を持てる点が `ToolValues` と違う。
 * 鍵が無い引数は未指定。
 */
export type FormDraft = Record<string, ToolValue>;

/**
 * 入力中の値から、送る `values` を作る。空の文字列と空の配列は鍵ごと落とす。
 * 値の前後の空白は意味を持つことがある (パス、USI オプション) ので削らない。
 */
export function draftToValues(draft: FormDraft, args: readonly ArgSpec[]): ToolValues {
    const values: ToolValues = {};
    for (const arg of args) {
        if (!isSupportedArg(arg)) continue;
        const raw = draft[arg.id];
        if (raw === undefined) continue;
        if (typeof raw === "boolean") {
            if (arg.value.kind === "flag") {
                if (raw) values[arg.id] = true;
            } else if (arg.value.kind === "bool") {
                values[arg.id] = raw;
            }
            continue;
        }
        if (Array.isArray(raw)) {
            const items = raw.filter((item) => item !== "");
            if (items.length > 0) values[arg.id] = items;
            continue;
        }
        if (raw !== "") values[arg.id] = isMultiValueArg(arg) ? [raw] : raw;
    }
    return values;
}

export interface RestoreIssue {
    argId: string;
    /**
     * `mismatch`: 今の定義の欄に入れられない形の値。欄は空のままにし、入れ直すまで実行させない。
     * `dropped`: 今の定義に無い・画面から指定できない引数の値。外したことを知らせる。
     */
    kind: "mismatch" | "dropped";
    /** 元の値 (知らせの文に出す)。 */
    text: string;
}

export interface RestoredDraft {
    draft: FormDraft;
    issues: RestoreIssue[];
}

function restoreValue(arg: ArgSpec, value: ToolValue): ToolValue | null {
    const takesBoolean = arg.value.kind === "flag" || arg.value.kind === "bool";
    if (typeof value === "boolean") return takesBoolean ? value : null;
    if (takesBoolean) return null;
    if (Array.isArray(value)) {
        if (value.length === 0 || value.includes("")) return null;
        if (isMultiValueArg(arg)) return [...value];
        if (isInputListArg(arg)) {
            return value.some((item) => item.includes(",")) ? null : value.join(",");
        }
        return value.length === 1 ? value[0] : null;
    }
    if (value === "") return null;
    return isMultiValueArg(arg) ? [value] : value;
}

/**
 * 保存してあった `values` をフォームに戻す。文字列はそのままの表現で戻し、
 * 戻せなかった値は黙って変えずに `issues` で返す。`ignore` は画面が自分で付ける引数 (続きから実行のもの)。
 */
export function restoreDraft(
    values: ToolValues,
    args: readonly ArgSpec[],
    ignore: readonly string[] = [],
): RestoredDraft {
    const draft: FormDraft = {};
    const issues: RestoreIssue[] = [];
    const byId = new Map(args.map((arg) => [arg.id, arg]));
    for (const [id, value] of Object.entries(values)) {
        if (ignore.includes(id)) continue;
        const arg = byId.get(id);
        if (!arg || !isSupportedArg(arg)) {
            issues.push({ argId: id, kind: "dropped", text: valueText(value) });
            continue;
        }
        const restored = restoreValue(arg, value);
        if (restored === null) issues.push({ argId: id, kind: "mismatch", text: valueText(value) });
        else draft[id] = restored;
    }
    return { draft, issues };
}

export interface ResumeValues {
    values: ToolValues;
    /** 続きからの引数が今の定義と合わない。合わないまま送らず、実行させない。 */
    valid: boolean;
}

/**
 * 続きから実行のときに画面が自分で付ける引数。再開の計画の値を、今の引数定義に照らしてから使う
 * (定義に無い id・使えない引数・型の合わない値を、そのまま送らない)。
 */
export function resumeArgValues(planValues: ToolValues, description: ToolDescribe): ResumeValues {
    const resume = description.capabilities.resume;
    if (resume.mode !== "flag" && resume.mode !== "rerun") return { values: {}, valid: false };
    const values: ToolValues = {};
    for (const id of resume.args) {
        const arg = description.command.args.find((candidate) => candidate.id === id);
        const value = planValues[id];
        if (
            !arg ||
            value === undefined ||
            !arg.available ||
            arg.ui.gui === "blocked" ||
            !KNOWN_KINDS.has(arg.value.kind) ||
            !KNOWN_ROLES.has(arg.ui.role)
        ) {
            return { values: {}, valid: false };
        }
        const restored = restoreValue(arg, value);
        if (restored === null || (arg.value.kind === "flag" && restored !== true)) {
            return { values: {}, valid: false };
        }
        values[id] = restored;
    }
    return { values, valid: true };
}

export function setDraftValue(draft: FormDraft, argId: string, value: ToolValue): FormDraft {
    return { ...draft, [argId]: value };
}

/** 「既定に戻す」。鍵ごと消して未指定にする。 */
export function resetDraftValue(draft: FormDraft, argId: string): FormDraft {
    const { [argId]: _removed, ...rest } = draft;
    return rest;
}

/** フラグは、オフにしたら `false` を持たずに未指定へ戻す (未指定とオフは同じコマンドラインになる)。 */
export function setDraftFlag(draft: FormDraft, argId: string, on: boolean): FormDraft {
    return on ? setDraftValue(draft, argId, true) : resetDraftValue(draft, argId);
}

function draftItems(draft: FormDraft, argId: string): string[] {
    const value = draft[argId];
    if (Array.isArray(value)) return value;
    return typeof value === "string" ? [value] : [];
}

export function addDraftItem(draft: FormDraft, argId: string, item = ""): FormDraft {
    return setDraftValue(draft, argId, [...draftItems(draft, argId), item]);
}

export function setDraftItem(
    draft: FormDraft,
    argId: string,
    index: number,
    item: string,
): FormDraft {
    const items = draftItems(draft, argId);
    if (index >= items.length) return setDraftValue(draft, argId, [...items, item]);
    return setDraftValue(
        draft,
        argId,
        items.map((current, i) => (i === index ? item : current)),
    );
}

/** 最後の 1 つを外したら、空の配列を残さずに未指定へ戻す。 */
export function removeDraftItem(draft: FormDraft, argId: string, index: number): FormDraft {
    const items = draftItems(draft, argId).filter((_, i) => i !== index);
    return items.length > 0 ? setDraftValue(draft, argId, items) : resetDraftValue(draft, argId);
}

export type ArgBlock =
    | { kind: "unsupported" }
    | { kind: "conflict"; otherId: string }
    | { kind: "requires"; otherId: string };

/**
 * 入力を無効にする理由。排他の相手が**明示されている**ときと、前提の引数が未指定のときに無効にする。
 * 相手が既定値を見せているだけでは無効にしない。自分も明示されているときは、消せるように無効にしない
 * (食い違いは検証のエラーとして出る)。
 */
export function argBlock(
    arg: ArgSpec,
    values: ToolValues,
    args: readonly ArgSpec[],
): ArgBlock | null {
    if (!isSupportedArg(arg)) return { kind: "unsupported" };
    if (values[arg.id] !== undefined) return null;
    const conflicting =
        arg.conflicts_with.find((id) => values[id] !== undefined) ??
        args.find(
            (other) => other.conflicts_with.includes(arg.id) && values[other.id] !== undefined,
        )?.id;
    if (conflicting) return { kind: "conflict", otherId: conflicting };
    const missing = arg.requires.find((id) => values[id] === undefined);
    if (missing) return { kind: "requires", otherId: missing };
    return null;
}

/** 指定しないと実行できない引数か。`required_unless` の相手が明示されていれば、無くてよい。 */
export function isRequiredNow(arg: ArgSpec, values: ToolValues): boolean {
    if (!arg.required && arg.required_unless.length === 0) return false;
    return !arg.required_unless.some((id) => values[id] !== undefined);
}

export function modifiedCount(values: ToolValues, args: readonly ArgSpec[]): number {
    return args.filter((arg) => values[arg.id] !== undefined).length;
}

export function defaultText(arg: ArgSpec): string | null {
    if (!arg.default || arg.default.length === 0) return null;
    return arg.default.join(", ");
}

/** 値を画面に出す文字にする (設定の要約、全部の設定)。真偽値は呼ぶ側が言葉にする。 */
function valueText(value: ToolValue): string {
    if (typeof value === "boolean") return String(value);
    return Array.isArray(value) ? value.join("、") : value;
}
