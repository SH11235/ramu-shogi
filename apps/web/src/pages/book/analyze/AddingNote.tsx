import type { AddedStep } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import { stepName } from "../added/names";
import { rem } from "../layout";

/** 手の名前を全部書く数の上限。これより長ければ、初めと終わりの手だけを書く。 */
const NAMED = 3;

/** まとめて足す手。長くても 1 行に収まるように書く。 */
function stepsText(steps: readonly AddedStep[], notation: MoveDisplayNotation): string {
    const n = steps.length;
    if (n > NAMED) {
        const [first, last] = [steps[0], steps[n - 1]].map((step) => stepName(step, notation));
        return t("bookPage.analyze.range", { first, last, n });
    }
    return steps.map((step, i) => stepName(step, notation, steps[i - 1]?.usi)).join(" → ");
}

/** ほかに何も書かない所での高さ。 */
export const ADDING_NOTE_HEIGHT = 36;

interface AddingNoteProps {
    height: number;
    /** 別のタブで足していて、足せない。 */
    blocked: boolean;
    /** 行のボタンで、その手と一緒に足す手。 */
    steps: readonly AddedStep[];
    /** もう定跡に入った。 */
    done: boolean;
}

/** 行のボタンで、その手と一緒に何が入るかの 1 行。足した後も、下の行を動かさないように残す。 */
export function AddingNote({ height, blocked, steps, done }: AddingNoteProps) {
    const notation = useMoveDisplayNotation();
    const moves = stepsText(steps, notation);
    let text = done
        ? t("bookPage.analyze.togetherDone", { moves })
        : t("bookPage.analyze.together", { moves });
    if (blocked) text = t("bookPage.analyze.readOnly");
    return (
        <div
            className="flex shrink-0 items-center border-b border-border bg-wafuu-washi px-3 text-xs text-wafuu-sumi"
            style={{ height: rem(height) }}
        >
            <p className="truncate">{text}</p>
        </div>
    );
}
