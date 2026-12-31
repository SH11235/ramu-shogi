import { NnueError } from "./errors";
import { validateLayerStacks } from "./layer-stacks";
import type { NnueFormat, NnueMeta } from "./types";

export function requiresLayerStacks(format?: Partial<NnueFormat>): boolean {
    return Boolean(format?.architecture?.includes("LayerStacks") && !format.embeddedRouting);
}

type PresetVersion = Pick<NnueMeta, "listedAt" | "releasedAt">;

function compareDates(a: string | undefined, b: string | undefined): number | null {
    const difference = Date.parse(a ?? "") - Date.parse(b ?? "");
    return Number.isNaN(difference) || difference === 0 ? null : difference;
}

const isListed = ({ listedAt }: PresetVersion) => !Number.isNaN(Date.parse(listedAt ?? ""));

/**
 * 配布 AI の版 `a` が `b` より新しければ正、古ければ負。どちらとも言えなければ null。
 * 保存した日時では決めない（古い一覧を持つタブは、新しい版より後に古い版を保存する）。
 */
export function comparePresetVersions(a: PresetVersion, b: PresetVersion): number | null {
    return (
        compareDates(a.listedAt, b.listedAt) ??
        compareDates(a.releasedAt, b.releasedAt) ??
        // リリース日を変えずに中身を差し替えた配布がある。一覧の日時の無い版は、日時を記録しないアプリが
        // 保存したものなので、日時のある版より古いとみなす。
        (Number(isListed(a)) - Number(isListed(b)) || null)
    );
}

/**
 * 同じ配布 AI が端末に複数あるときに使う版。より新しい版があると分かるものを除き、残りから最後に
 * 保存したものを選ぶ。一覧の並び順では変わらない。
 */
export function latestPresetMeta(metas: readonly NnueMeta[], presetKey: string): NnueMeta | null {
    const versions = metas.filter(
        (meta) => meta.source === "preset" && meta.presetKey === presetKey,
    );
    const newest = versions.filter(
        (meta) => !versions.some((other) => (comparePresetVersions(other, meta) ?? 0) > 0),
    );
    const [latest] = (newest.length > 0 ? newest : versions).sort(
        (a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1),
    );
    return latest ?? null;
}

export class NnueMetaProblem extends NnueError {
    constructor(
        readonly reason: "fvScaleRequired" | "layerStacksRequired" | "invalidLayerStacks",
        readonly displayName: string,
        cause?: unknown,
    ) {
        super(
            "NNUE_RESOLVE_FAILED",
            reason === "fvScaleRequired" ? "FV_SCALE is required" : "振り分け方式を設定できません",
            cause,
        );
        this.name = "NnueMetaProblem";
    }
}

/**
 * この評価関数をエンジンに渡せない理由。渡せるなら null。
 * 対局・解析で使う前の確認と、自動で選ぶときの候補の確認で同じ判定を使う。
 */
export function findNnueMetaProblem(
    meta: NnueMeta,
    displayName: string = meta.displayName,
): NnueMetaProblem | null {
    if (meta.fvScale === undefined) {
        return new NnueMetaProblem("fvScaleRequired", displayName);
    }
    if (requiresLayerStacks(meta.format) && !meta.layerStacks) {
        return new NnueMetaProblem("layerStacksRequired", displayName);
    }
    if (meta.layerStacks) {
        try {
            validateLayerStacks(meta.layerStacks);
        } catch (error) {
            return new NnueMetaProblem("invalidLayerStacks", displayName, error);
        }
    }
    return null;
}
