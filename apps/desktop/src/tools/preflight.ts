import type { ArgSpec, ToolValues, ValidationPlan } from "./api";
import type { PlanOutput } from "./client";
import type { ValidationState } from "./useValidation";

/** 実行すると元の中身が残らない出力。 */
export function overwrittenOutputs(plan: ValidationPlan | null): PlanOutput[] {
    return (plan?.outputs ?? []).filter(
        (output) => output.exists && output.on_existing === "overwrite",
    );
}

/** 既にある出力のうち、済んだものとして書かずに飛ばす分。 */
export function skippedOutputs(plan: ValidationPlan | null): PlanOutput[] {
    return (plan?.outputs ?? []).filter(
        (output) => output.exists && output.on_existing === "skip" && output.kind === "file",
    );
}

function refusedOutputs(plan: ValidationPlan | null): PlanOutput[] {
    return (plan?.outputs ?? []).filter(
        (output) => output.exists && output.on_existing === "refuse",
    );
}

const IRREVERSIBLE_FLAG_DANGERS = new Set(["overwrites_output", "truncates_output"]);

export interface ConfirmTargets {
    /** 上書きされる出力のパス (`confirmedOverwrites` として送る)。 */
    paths: string[];
    /** 有効にしてある、元に戻せない操作の引数。 */
    dangerArgs: ArgSpec[];
}

/**
 * 「実行する」の後にもう 1 回確かめる対象。上書きされる出力と、利用者が有効にした元に戻せない操作
 * (既にある出力を空にする、など) の両方を、実行の計画と値から拾う。
 */
export function confirmTargets(
    plan: ValidationPlan | null,
    values: ToolValues,
    args: readonly ArgSpec[],
): ConfirmTargets {
    return {
        paths: overwrittenOutputs(plan).map((output) => output.path),
        dangerArgs: args.filter(
            (arg) =>
                (arg.value.kind === "flag" || arg.value.kind === "bool") &&
                values[arg.id] === true &&
                arg.ui.dangers.some((danger) => IRREVERSIBLE_FLAG_DANGERS.has(danger)),
        ),
    };
}

export function needsConfirm(targets: ConfirmTargets): boolean {
    return targets.paths.length > 0 || targets.dangerArgs.length > 0;
}

export interface SpaceShortage {
    /** 空きが足りない置き場 (検証が返した `free_space` のパス)。 */
    path: string;
    neededBytes: number;
    availableBytes: number;
}

type FreeSpace = readonly { path: string; available_bytes: number | null }[];

/** パスが載っている置き場。いちばん深く一致するものを使う。 */
export function freeSpaceEntry(
    path: string | undefined,
    freeSpace: FreeSpace,
): FreeSpace[number] | null {
    if (!path) return freeSpace.length === 1 ? freeSpace[0] : null;
    const contains = (root: string) => {
        if (path === root) return true;
        const base = root.replace(/[\\/]+$/, "");
        return path.startsWith(base) && /^[\\/]/.test(path.slice(base.length));
    };
    return (
        freeSpace
            .filter((entry) => contains(entry.path))
            .sort((a, b) => b.path.length - a.path.length)[0] ?? null
    );
}

/**
 * 出力と一時領域の見積もりが、置き場の空きを超える所。同じ置き場に載る分は足して比べる。
 * 既にある出力を上書きするときは、消える分の空きが戻るので足りないとは言い切れず、数えない。
 */
export function spaceShortages(plan: ValidationPlan | null, freeSpace: FreeSpace): SpaceShortage[] {
    if (!plan || overwrittenOutputs(plan).length > 0) return [];
    const needs = new Map<string, number>();
    const add = (path: string | undefined, bytes: number | null) => {
        const entry = bytes === null ? null : freeSpaceEntry(path, freeSpace);
        if (entry && bytes !== null) needs.set(entry.path, (needs.get(entry.path) ?? 0) + bytes);
    };
    add(plan.outputs[0]?.path, plan.estimated_output_bytes);
    add(plan.temp_dirs[0], plan.estimated_temp_bytes);
    return freeSpace.flatMap((entry) => {
        const needed = needs.get(entry.path);
        return needed !== undefined &&
            entry.available_bytes !== null &&
            needed > entry.available_bytes
            ? [{ path: entry.path, neededBytes: needed, availableBytes: entry.available_bytes }]
            : [];
    });
}

export type RunBlock =
    | "starting"
    | "checking"
    | "required"
    | "restore"
    | "errors"
    | "failed"
    | "space";

/**
 * 「実行する」を押せない理由。押せるなら null。
 * 今の入力に対する検証の結果が届いていて、エラーも競合も無いときだけ押せる。
 */
export function runBlock(input: {
    validation: Pick<ValidationState, "checking" | "current" | "response" | "error">;
    /** 必須の項目がまだ空の、開いたばかりのフォームか。 */
    pristine: boolean;
    /**
     * 検証の外で見つけた、実行を止める問題。`restore` は前の設定から戻せなかった値や合わない続きからの設定、
     * `required` は画面の側でまだ決まっていない項目。
     */
    blocked: "restore" | "required" | "errors" | null;
    starting: boolean;
}): RunBlock | null {
    const { validation } = input;
    if (input.starting) return "starting";
    if (input.blocked) return input.blocked;
    if (validation.error !== null) return "failed";
    if (validation.checking || !validation.current || !validation.response) return "checking";
    const { validation: result, conflicts } = validation.response;
    if (result.ok && conflicts.length === 0 && refusedOutputs(result.plan).length === 0) {
        return spaceShortages(result.plan, validation.response.free_space).length > 0
            ? "space"
            : null;
    }
    return input.pristine ? "required" : "errors";
}

/** 確認の欄の中の、帯から移る先。 */
export type PreflightSection = "writes" | "issues" | "run";

/**
 * 実行前の確認の「今いちばん大事な 1 つ」。狭い幅では下端の帯の 1 行がこれだけを伝えるので、
 * どの設定の画面でも同じ優先順で決める: 始められなかった理由 → エラー → 断られる出力・競合 →
 * 空き不足 → 押せない理由 → 上書き → 注意 → 実行できる。
 */
export type PreflightLead =
    | { kind: "start_error" }
    | { kind: "errors"; count: number }
    | { kind: "refused"; count: number }
    | { kind: "conflict"; count: number }
    | { kind: "space"; shortage: SpaceShortage }
    | { kind: "block"; block: RunBlock }
    | { kind: "overwrite"; count: number }
    | { kind: "warnings"; count: number }
    | { kind: "ready" };

export function preflightLead(input: {
    validation: Pick<ValidationState, "current" | "response">;
    /** 画面に出しているエラーの件数 (検証のエラーと、検証の外で見つけた問題)。 */
    errorCount: number;
    warningCount: number;
    block: RunBlock | null;
    startError: string | null;
}): PreflightLead {
    if (input.startError !== null) return { kind: "start_error" };
    if (input.errorCount > 0) return { kind: "errors", count: input.errorCount };
    const response = input.validation.current ? input.validation.response : null;
    const plan = response?.validation.plan ?? null;
    const refused = refusedOutputs(plan).length;
    if (refused > 0) return { kind: "refused", count: refused };
    if (response && response.conflicts.length > 0) {
        return { kind: "conflict", count: response.conflicts.length };
    }
    const shortage = response?.validation.ok
        ? spaceShortages(plan, response.free_space)[0]
        : undefined;
    if (shortage) return { kind: "space", shortage };
    if (input.block !== null) return { kind: "block", block: input.block };
    const overwrites = overwrittenOutputs(plan).length;
    if (overwrites > 0) return { kind: "overwrite", count: overwrites };
    if (input.warningCount > 0) return { kind: "warnings", count: input.warningCount };
    return { kind: "ready" };
}

export function leadSection(lead: PreflightLead): PreflightSection {
    switch (lead.kind) {
        case "refused":
        case "overwrite":
            return "writes";
        case "start_error":
        case "block":
        case "ready":
            return "run";
        default:
            return "issues";
    }
}

export function preflightSectionId(section: PreflightSection): string {
    return `tools-preflight-${section}`;
}
