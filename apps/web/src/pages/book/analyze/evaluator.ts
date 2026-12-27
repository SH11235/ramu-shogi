import {
    createDefaultNnueSelection,
    DEFAULT_PRESET_KEY,
    type NnueMeta,
    type NnueSelection,
    type PresetConfig,
} from "@shogi/app-core";
import { presetDownloadSize } from "@shogi/ui/components/shogi-match/hooks/useMatchNnueDownload";
import {
    isNnueSelectionUsable,
    preferLocalNnueSelection,
} from "@shogi/ui/components/shogi-match/utils/nnueSelectionUtils";

/** 選んである評価関数。`auto` は、利用者が選んだのではなく既定のまま。 */
type ChosenEvaluator = NnueSelection & { auto?: true };

/**
 * 検討に使う評価関数。駒得の評価は定跡の評価値と並べられず、足しても値が合わないので使わない。
 * 選んである評価関数がこの端末で使えなければ、使えるほかのものにする。端末に 1 つも無ければ、
 * 利用者が選んだ配布 AI。それも無ければ null。
 */
export function bookEvaluator(
    { presetKey, nnueId, auto }: ChosenEvaluator,
    metas: readonly NnueMeta[],
): NnueSelection | null {
    const nnueList = [...metas];
    const isMaterial = presetKey === null && nnueId === null;
    const wanted = isMaterial
        ? createDefaultNnueSelection(DEFAULT_PRESET_KEY)
        : { presetKey, nnueId };
    const found = preferLocalNnueSelection(wanted, {
        nnueList,
        presetKeys: nnueList.flatMap((meta) => meta.presetKey ?? []),
    });
    if (isNnueSelectionUsable(found, nnueList)) return found;
    return presetKey !== null && !auto ? wanted : null;
}

/** まだ 1 つも選んでいない人に勧める、いちばん軽い配布 AI。 */
export function lightestPreset(presets: readonly PresetConfig[]): NnueSelection | null {
    const [lightest] = [...presets].sort((a, b) => presetDownloadSize(a) - presetDownloadSize(b));
    return lightest ? { presetKey: lightest.presetKey, nnueId: null } : null;
}
