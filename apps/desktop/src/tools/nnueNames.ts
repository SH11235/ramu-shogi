import type { NnueMeta } from "@shogi/app-core";
import { t } from "@shogi/i18n";

const NNUE_PATH = /[^\s=,;]*[\\/]nnue[\\/]([^\\/\s=,;]+)\.(nnue|progress)(?![\w.])/g;

export type NnueNames = ReadonlyMap<string, string>;

export function nnueNamesOf(nnues: readonly NnueMeta[]): NnueNames {
    return new Map(nnues.map((meta) => [meta.id, meta.displayName]));
}

/**
 * 文字の中の、Desktop が管理する評価関数のファイルのパスを、評価関数の呼び名に置き換える
 * (アプリのデータ置き場のパスは内部の名前で、利用者は呼び名で選んでいる)。
 * 置き換えが無ければ null を返す。
 */
export function nnueDisplayText(text: string, names: NnueNames): string | null {
    let replaced = false;
    const result = text.replace(NNUE_PATH, (_match, id: string, extension: string) => {
        replaced = true;
        const name = names.get(id) ?? t("desktop.toolsMatch.nnueMissingOption");
        return extension === "nnue"
            ? name
            : t("desktop.toolsEvaluator.progressCoeffValue", { name });
    });
    return replaced ? result : null;
}
