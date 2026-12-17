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

/** スレッド数と Hash を引数で渡すツールでは、USI オプションとして重ねて渡さない。 */
function managedOptions(args: readonly ArgSpec[]): ReadonlySet<string> {
    const ids = new Set(args.map((arg) => arg.id));
    return ids.has("threads") || ids.has("hash_mb") ? TOURNAMENT_MANAGED_OPTIONS : new Set();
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
    const managed = managedOptions(args);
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

/** `Name=Value` (番号つきなら `0:Name=Value`) を、番号と名前に分ける。 */
function parseOption(entry: string, indexed: boolean): { index: string; name: string } | null {
    let rest = entry;
    let index = "";
    if (indexed) {
        const colon = rest.indexOf(":");
        if (colon < 0) return null;
        index = rest.slice(0, colon);
        rest = rest.slice(colon + 1);
    }
    const equals = rest.indexOf("=");
    return equals < 0 ? null : { index, name: rest.slice(0, equals) };
}

/**
 * 実行したジョブの値から、`withSavedEngineOptions` が足した保存済みのオプションを取り除く
 * (もう一度実行・汎用のフォームで開くときに、利用者が書いた分として取り込まないため)。
 * 足した分はエンジンごとに先頭に並ぶので、エンジン (番号) ごとに、保存済みのオプションの名前が
 * 重ならずに続く先頭の並びが保存済みの名前を全部含むときだけ、その並びを外す。同じ名前が 2 回目に
 * 出たら、それは利用者が書いた上書きとして残す。保存済みのオプションを読めなかったエンジンの分、
 * 名前が一部しかそろわない分は、利用者が書いたものかもしれないので何も外さない。
 */
export function withoutSavedEngineOptions(
    values: ToolValues,
    args: readonly ArgSpec[],
    saved: ReadonlyMap<string, SavedEngineOptions>,
): ToolValues {
    const managed = managedOptions(args);
    const namesOf = (reference: string): ReadonlySet<string> | null => {
        const id = registeredId(reference);
        const options = id === null ? undefined : saved.get(id);
        if (!options) return null;
        return new Set(
            options.options.map((option) => option.name).filter((name) => !managed.has(name)),
        );
    };
    const strip = (
        entries: readonly string[],
        indexed: boolean,
        namesAt: (index: string) => ReadonlySet<string> | null,
    ): string[] => {
        // 番号ごとに、保存済みの名前が重ならずに続く先頭の並び (の位置) を集める。
        const runs = new Map<string, { names: Set<string>; positions: number[] }>();
        const done = new Set<string>();
        entries.forEach((entry, position) => {
            const parsed = parseOption(entry, indexed);
            if (!parsed || done.has(parsed.index)) return;
            const run = runs.get(parsed.index) ?? { names: new Set<string>(), positions: [] };
            if (namesAt(parsed.index)?.has(parsed.name) && !run.names.has(parsed.name)) {
                run.names.add(parsed.name);
                run.positions.push(position);
                runs.set(parsed.index, run);
            } else {
                done.add(parsed.index);
            }
        });
        // 保存済みのオプションが全部そろって並んでいるときだけ、足した分と見なして外す
        // (一部だけなら、利用者が書いた値かもしれないので残す)。
        const removed = new Set<number>();
        for (const [index, run] of runs) {
            if (run.names.size > 0 && run.names.size === namesAt(index)?.size) {
                for (const position of run.positions) removed.add(position);
            }
        }
        return entries.filter((_entry, position) => !removed.has(position));
    };

    const engineArgs = args.filter((arg) => arg.ui.role === "engine_executable");
    const indexed = args.find((arg) => arg.ui.role === "indexed_usi_option");
    const common = args.find((arg) => arg.ui.role === "usi_option");
    const next: ToolValues = { ...values };
    const replace = (argId: string, entries: string[]) => {
        if (entries.length > 0) next[argId] = entries;
        else delete next[argId];
    };
    for (const arg of engineArgs) {
        const value = values[arg.id];
        if (Array.isArray(value) && indexed) {
            const entries = references(next[indexed.id]);
            replace(
                indexed.id,
                strip(entries, true, (index) => {
                    const reference = /^\d+$/.test(index) ? value[Number(index)] : undefined;
                    return reference === undefined ? null : namesOf(reference);
                }),
            );
        } else if (typeof value === "string" && common) {
            const names = namesOf(value);
            if (names)
                replace(
                    common.id,
                    strip(references(next[common.id]), false, () => names),
                );
        }
    }
    return next;
}
