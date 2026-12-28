import type { AddedStep } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import { stepName } from "../added/names";
import { signed } from "../viewer/values";
import { usePressed } from "./usePressed";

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

/** 足した手より良いのに、まだ入っていない手。 */
export interface BetterMove {
    usi: string;
    /** `☗7九玉`。 */
    name: string;
    /** 足すと入る値。 */
    value: number;
    steps: AddedStep[];
}

interface AddingNoteProps {
    /** 別のタブで足していて、足せない。 */
    blocked: boolean;
    /** 行のボタンで、その手と一緒に足す手。 */
    steps: readonly AddedStep[];
    /** もう定跡に入った。 */
    done: boolean;
    better: BetterMove | null;
    busy: boolean;
    onAdd: (better: BetterMove) => void;
}

/**
 * 定跡の手がまだ無いか、足した手しか無い局面の、行の上の 1 行。書くことが替わっても、下の行を動かさない。
 */
export function AddingNote({ blocked, steps, done, better, busy, onAdd }: AddingNoteProps) {
    const notation = useMoveDisplayNotation();
    const moves = steps.length > 0 ? stepsText(steps, notation) : null;
    let text = done ? t("bookPage.analyze.onlyAdded") : t("bookPage.analyze.beyond");
    if (moves !== null) {
        text = done
            ? t("bookPage.analyze.togetherDone", { moves })
            : t("bookPage.analyze.together", { moves });
    }
    if (blocked) text = t("bookPage.analyze.readOnly");
    return (
        <div className="flex h-full items-center border-b border-border bg-wafuu-washi px-3 text-xs text-wafuu-sumi">
            {better && !blocked ? (
                <BetterButton better={better} busy={busy} onAdd={onAdd} />
            ) : (
                <p className="truncate">{text}</p>
            )}
        </div>
    );
}

/** 足した手だけでは手前の評価値が下がるので、今の読みの最善も入れる。 */
function BetterButton({
    better,
    busy,
    onAdd,
}: { better: BetterMove } & Pick<AddingNoteProps, "busy" | "onAdd">) {
    const { shown, handlers } = usePressed(better, {
        locked: false,
        onPress: (chosen) => !busy && onAdd(chosen),
    });
    return (
        <Button
            className="relative -ms-1.5 h-7 px-2 text-xs after:absolute after:inset-x-0 after:-inset-y-1"
            aria-busy={busy}
            {...handlers}
        >
            {t("bookPage.analyze.addBetter", { move: shown.name, value: signed(shown.value) })}
        </Button>
    );
}
