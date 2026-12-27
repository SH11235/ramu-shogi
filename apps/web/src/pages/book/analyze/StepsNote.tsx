import type { AddedStep } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import { stepName } from "../added/names";
import { ROW_BUTTON_CLASS } from "../viewer/rowButton";

/** 手の名前を全部書く数の上限。これより長ければ、初めと終わりの手だけを書く。 */
const NAMED = 3;

/** まとめて足すか取り消す手。長くても 1 行に収まるように書く。 */
function stepsText(steps: readonly AddedStep[], notation: MoveDisplayNotation): string {
    const n = steps.length;
    if (n > NAMED) {
        const [first, last] = [steps[0], steps[n - 1]].map((step) => stepName(step, notation));
        return t("bookPage.analyze.range", { first, last, n });
    }
    return steps.map((step, i) => stepName(step, notation, steps[i - 1])).join(" → ");
}

const ROW_CLASS = "flex h-full items-center gap-3 border-b border-border text-xs text-wafuu-sumi";

/** 行のボタンで、その手と一緒に足す手。別のタブで足していて足せなければ、`steps` は null。 */
export function EarlierSteps({ steps }: { steps: readonly AddedStep[] | null }) {
    const notation = useMoveDisplayNotation();
    return (
        <p className={`${ROW_CLASS} bg-wafuu-washi px-3`}>
            <FitText align="start">
                {steps
                    ? t("bookPage.analyze.together", { moves: stepsText(steps, notation) })
                    : t("bookPage.analyze.readOnly")}
            </FitText>
        </p>
    );
}

interface AddedChainProps {
    /** 上の行の手と、それと一緒に足した手。 */
    steps: readonly AddedStep[];
    busy: boolean;
    onUndo: () => void;
}

/** 行の手を取り消すと、一緒に消える手。その行のすぐ下に、同じ面で続ける。 */
export function AddedChain({ steps, busy, onUndo }: AddedChainProps) {
    const notation = useMoveDisplayNotation();
    const moves = stepsText(steps, notation);
    return (
        <div className={`${ROW_CLASS} bg-wafuu-washi ps-10 pe-3`}>
            <FitText align="start">{moves}</FitText>
            <Button
                variant="outline"
                className={ROW_BUTTON_CLASS}
                aria-label={`${moves} ${t("bookPage.added.undo")}`}
                aria-busy={busy}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => !busy && onUndo()}
            >
                {t("bookPage.added.undo")}
            </Button>
        </div>
    );
}
