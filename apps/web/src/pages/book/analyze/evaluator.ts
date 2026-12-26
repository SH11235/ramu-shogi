import {
    createDefaultNnueSelection,
    DEFAULT_PRESET_KEY,
    type NnueMeta,
    type NnueSelection,
} from "@shogi/app-core";
import { preferLocalNnueSelection } from "@shogi/ui/components/shogi-match/utils/nnueSelectionUtils";

/**
 * 検討に使う評価関数。駒得の評価は定跡の評価値と並べられず、足しても値が合わないので使わない。
 * 選んである評価関数がこの端末で使えなければ、使えるほかのものにする。
 */
export function bookEvaluator(
    selection: NnueSelection,
    nnueList: readonly NnueMeta[],
): NnueSelection {
    const isMaterial = selection.presetKey === null && selection.nnueId === null;
    return preferLocalNnueSelection(
        isMaterial ? createDefaultNnueSelection(DEFAULT_PRESET_KEY) : selection,
        {
            nnueList: [...nnueList],
            presetKeys: nnueList.flatMap(({ presetKey }) => presetKey ?? []),
        },
    );
}
