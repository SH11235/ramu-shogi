import type { AddedStep } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import { stepName } from "../added/names";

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

interface EarlierStepsProps {
    /** 別のタブで足していて足せなければ null。 */
    steps: readonly AddedStep[] | null;
    /** もう足した。行の数を変えると、続けて押した所に別の手が来る。 */
    done: boolean;
}

/** 行のボタンで、その手と一緒に足す手。 */
export function EarlierSteps({ steps, done }: EarlierStepsProps) {
    const notation = useMoveDisplayNotation();
    const moves = steps && stepsText(steps, notation);
    return (
        <p className="flex h-full items-center border-b border-border bg-wafuu-washi px-3 text-xs text-wafuu-sumi">
            <FitText align="start">
                {moves === null
                    ? t("bookPage.analyze.readOnly")
                    : done
                      ? t("bookPage.analyze.togetherDone", { moves })
                      : t("bookPage.analyze.together", { moves })}
            </FitText>
        </p>
    );
}
