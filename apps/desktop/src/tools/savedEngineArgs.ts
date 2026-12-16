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
    const result: SavedEngineArgs = { values, loading: false, invalid: false };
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
    for (const arg of engineArgs) {
        const value = values[arg.id];
        if (Array.isArray(value) && indexed) {
            const added = value.flatMap((reference, index) => {
                const id = registeredId(reference);
                return id === null ? [] : optionsOf(id).map((option) => `${index}:${option}`);
            });
            if (added.length > 0) next[indexed.id] = [...added, ...references(next[indexed.id])];
        } else if (typeof value === "string" && common) {
            const id = registeredId(value);
            const added = id === null ? [] : optionsOf(id);
            if (added.length > 0) next[common.id] = [...added, ...references(next[common.id])];
        }
    }
    result.values = next;
    return result;
}
