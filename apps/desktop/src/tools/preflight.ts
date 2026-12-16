import type { ArgSpec, ToolValues, ValidationPlan } from "./api";
import type { PlanOutput } from "./client";
import type { ValidationState } from "./useValidation";

/** 実行すると元の中身が残らない出力。 */
function overwrittenOutputs(plan: ValidationPlan | null): PlanOutput[] {
    return (plan?.outputs ?? []).filter(
        (output) => output.exists && output.on_existing === "overwrite",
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
    blocked: "restore" | "required" | null;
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
