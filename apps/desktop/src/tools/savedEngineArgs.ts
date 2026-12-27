import type { ArgSpec, ToolValues } from "./api";
import { type SavedEngineOptions, savedUsiOptions, TOURNAMENT_MANAGED_OPTIONS } from "./matchModel";

const ENGINE_PREFIX = "engine:";
const BUNDLED = "bundled";

function registeredId(reference: string): string | null {
    if (!reference.startsWith(ENGINE_PREFIX)) return null;
    const id = reference.slice(ENGINE_PREFIX.length);
    return id === BUNDLED ? null : id;
}

function references(value: ToolValues[string] | undefined): string[] {
    if (typeof value === "string") return [value];
    return Array.isArray(value) ? value : [];
}

/** 値の中で選ばれている、登録済みのエンジンの id。 */
export function registeredEngineIds(values: ToolValues, args: readonly ArgSpec[]): string[] {
    const ids = args
        .filter((arg) => arg.ui.role === "engine_executable")
        .flatMap((arg) => references(values[arg.id]))
        .flatMap((reference) => registeredId(reference) ?? []);
    return [...new Set(ids)];
}

export interface SavedEngineArgs {
    values: ToolValues;
    /** 保存済みのオプションをまだ読めていないエンジンがある。 */
    loading: boolean;
    /** 保存済みのオプションに、渡せない値を持つエンジンがある。 */
    invalid: boolean;
    /** 引数の id ごとの、先頭に足した保存済みのオプション (`values` の先頭と同じ並び)。 */
    added: Record<string, string[]>;
}

/**
 * 引数定義から作るフォームで登録済みのエンジンを選んだとき、そのエンジンの保存済みのオプションを
 * USI オプションの引数に足す (Rust 側は実行ファイルの場所しか解決しないので、足さないと対局の画面と
 * 違う設定で動く)。利用者が同じ欄に書いた分は後ろに置く: ツールは後に書いた同じ名前を優先する。
 */
export function withSavedEngineOptions(
    values: ToolValues,
    args: readonly ArgSpec[],
    saved: ReadonlyMap<string, SavedEngineOptions>,
): SavedEngineArgs {
    const result: SavedEngineArgs = { values, loading: false, invalid: false, added: {} };
    const byId = new Map(args.map((arg) => [arg.id, arg]));
    // スレッド数と Hash を引数で渡すツールでは、USI オプションとして重ねて渡さない。
    const managed =
        byId.has("threads") || byId.has("hash_mb") ? TOURNAMENT_MANAGED_OPTIONS : new Set<string>();
    const optionsOf = (engineId: string): string[] => {
        const options = saved.get(engineId);
        if (!options) {
            result.loading = true;
            return [];
        }
        const built = savedUsiOptions(options, managed);
        if (built === null) result.invalid = true;
        return built ?? [];
    };

    const engineArgs = args.filter((arg) => arg.ui.role === "engine_executable");
    const indexed = args.find((arg) => arg.ui.role === "indexed_usi_option");
    const common = args.find((arg) => arg.ui.role === "usi_option");
    const next: ToolValues = { ...values };
    const prepend = (argId: string, added: string[]) => {
        if (added.length === 0) return;
        next[argId] = [...added, ...references(next[argId])];
        result.added[argId] = [...added, ...(result.added[argId] ?? [])];
    };
    for (const arg of engineArgs) {
        const value = values[arg.id];
        if (Array.isArray(value) && indexed) {
            prepend(
                indexed.id,
                value.flatMap((reference, index) => {
                    const id = registeredId(reference);
                    return id === null ? [] : optionsOf(id).map((option) => `${index}:${option}`);
                }),
            );
        } else if (typeof value === "string" && common) {
            const id = registeredId(value);
            prepend(common.id, id === null ? [] : optionsOf(id));
        }
    }
    result.values = next;
    return result;
}

/**
 * ジョブの記録に残した、足した保存済みのオプション (`SavedEngineArgs.added`) を値の先頭から外す。
 * 記録と値の先頭が食い違う引数があれば、どれが足した分か分からないので、値をそのまま返す。
 */
export function withoutAddedEngineOptions(
    values: ToolValues,
    added: Readonly<Record<string, readonly string[]>>,
): ToolValues {
    const next: ToolValues = { ...values };
    for (const [argId, entries] of Object.entries(added)) {
        const current = references(values[argId]);
        if (!entries.every((entry, position) => current[position] === entry)) return values;
        const rest = current.slice(entries.length);
        if (rest.length > 0) next[argId] = rest;
        else delete next[argId];
    }
    return next;
}
