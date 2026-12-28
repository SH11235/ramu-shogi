import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { UndoIcon } from "@shogi/ui/components/line-icons";
import { Button } from "@shogi/ui/primitives/button";
import { ROW_BUTTON_CLASS } from "../viewer/rowButton";
import { signed } from "../viewer/values";
import type { RowAction } from "./adding";
import { usePressed } from "./usePressed";

/** 何をするかを、押す前に言う。足したときに入る値は、同じ行の「定跡」か「今の読み」の列に出ている。 */
function labelOf(action: RowAction, slim: boolean): string {
    if (action.kind === "undo") {
        const { count: n } = action;
        return n > 1 && !slim ? t("bookPage.added.undoAll", { n }) : t("bookPage.added.undo");
    }
    const { steps } = action;
    if (action.kind === "revise") {
        if (slim) return t("bookPage.analyze.reviseShort");
        return t("bookPage.analyze.revise", { value: signed(steps.at(-1)?.value ?? 0) });
    }
    const n = steps.length;
    if (slim) return t("bookPage.analyze.addShort", { n });
    return n > 1 ? t("bookPage.analyze.addAll", { n }) : t("bookPage.analyze.add");
}

const ADD = { usageAction: "book.add" };

interface RowButtonProps {
    action: RowAction;
    /** 行の手。 */
    move: string;
    /** 狭い行。値は同じ行に出ているので、することだけを書く。 */
    slim?: boolean;
    busy: boolean;
    /** 行が動いているか、動いたばかりなので、押しても受け付けない。 */
    locked: boolean;
    /** 押し下げたときに出ていた内容を渡す。 */
    onPress: (action: RowAction) => void;
    /** 行と同じく、ボタンを見ている間も盤に細い矢印を足す。 */
    onLook: (looking: boolean) => void;
}

/** 行の手を定跡に足す・値を替える・取り消すボタン。 */
export function RowButton({
    action: now,
    move,
    slim = false,
    busy,
    locked,
    onPress,
    onLook,
}: RowButtonProps) {
    const { shown: action, handlers } = usePressed(now, {
        locked,
        onPress(chosen, count) {
            // 2 度続けて押したときに、足したばかりの手を取り消さない。
            if (!busy && !(chosen.kind === "undo" && count > 1)) onPress(chosen);
        },
    });
    const undoes = action.kind === "undo";
    const look = lookHandlers(onLook);
    return (
        <Button
            variant="outline"
            className={cn(ROW_BUTTON_CLASS, slim && "w-16", locked && "opacity-50")}
            aria-label={`${move} ${labelOf(action, false)}`}
            data-usage-action={undoes ? undefined : ADD.usageAction}
            // 足している間に使えなくすると、キーで押したときにフォーカスを失う。
            aria-busy={busy}
            aria-disabled={locked || undefined}
            disabled={action.kind === "revise" && action.same}
            {...look}
            {...handlers}
            onPointerLeave={(event) => {
                look.onPointerLeave(event);
                handlers.onPointerLeave(event);
            }}
        >
            {/* 手の数も書くと、印の入る幅が残らない。 */}
            {undoes && action.count === 1 && !slim && <UndoIcon className="size-3.5 shrink-0" />}
            {labelOf(action, slim)}
        </Button>
    );
}
