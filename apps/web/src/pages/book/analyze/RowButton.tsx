import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { UndoIcon } from "@shogi/ui/components/line-icons";
import { Button } from "@shogi/ui/primitives/button";
import { useRef } from "react";
import { ROW_BUTTON_CLASS } from "../viewer/rowButton";
import { signed } from "../viewer/values";
import type { RowAction } from "./adding";

/** 何が入るか、消えるかを、押す前に言う。読んだ値がそのまま入る手では、隣に出ている値を繰り返さない。 */
function labelOf(action: RowAction): string {
    if (action.kind === "undo") {
        const { count: n } = action;
        return n > 1 ? t("bookPage.added.undoAll", { n }) : t("bookPage.added.undo");
    }
    const { steps } = action;
    const read = steps.at(-1)?.value ?? 0;
    if (action.kind === "revise") return t("bookPage.analyze.revise", { value: signed(read) });
    const { lands } = action;
    if (lands !== null && lands !== read) {
        return t("bookPage.analyze.addAs", { value: signed(lands) });
    }
    return steps.length > 1
        ? t("bookPage.analyze.addAll", { n: steps.length })
        : t("bookPage.analyze.add");
}

const ADD = { usageAction: "book.add" };

interface RowButtonProps {
    action: RowAction;
    /** 行の手。 */
    move: string;
    busy: boolean;
    /** 足した手より良い、まだ入っていない手。 */
    urges: boolean;
    /** 押し下げたときに出ていた内容を渡す。離すまでに読みが進んで、値が替わることがある。 */
    onPress: (action: RowAction) => void;
    /** 行と同じく、ボタンを見ている間も盤に細い矢印を足す。 */
    onLook: (looking: boolean) => void;
}

/** 行の手を定跡に足す・値を替える・取り消すボタン。 */
export function RowButton({ action, move, busy, urges, onPress, onLook }: RowButtonProps) {
    const label = labelOf(action);
    const undoes = action.kind === "undo";
    const pressed = useRef<RowAction | null>(null);
    const { onPointerLeave, ...look } = lookHandlers(onLook);
    const letGo = () => {
        pressed.current = null;
    };
    return (
        <Button
            variant={urges && !undoes ? "default" : "outline"}
            className={ROW_BUTTON_CLASS}
            aria-label={`${move} ${label}`}
            data-usage-action={undoes ? undefined : ADD.usageAction}
            // 足している間に使えなくすると、キーで押したときにフォーカスを失う。
            aria-busy={busy}
            disabled={action.kind === "revise" && action.same}
            {...look}
            onPointerDown={() => {
                pressed.current = action;
            }}
            onPointerCancel={letGo}
            onPointerUp={({ currentTarget, clientX, clientY }) => {
                // 指は、ボタンの外で離しても、押したボタンに届く。
                if (!currentTarget.contains(document.elementFromPoint(clientX, clientY))) letGo();
            }}
            onPointerLeave={(event) => {
                onPointerLeave(event);
                // 指は、離してから押したことになるまでの間にも、ここを通る。
                if (event.pointerType === "mouse") letGo();
            }}
            // マウスで押したボタンにフォーカスが移ると、続けて押した Space が、検討を止めずにもう一度押す。
            onMouseDown={(event) => event.preventDefault()}
            onClick={({ detail }) => {
                // キーで押したときは、いまの内容を使う。
                const chosen = (detail > 0 && pressed.current) || action;
                letGo();
                // 2 度続けて押したときに、足したばかりの手を取り消さない。
                if (!busy && !(chosen.kind === "undo" && detail > 1)) onPress(chosen);
            }}
        >
            {/* 手の数も書くと、印の分だけ字が小さくなる。 */}
            {undoes && action.count === 1 && <UndoIcon className="size-3.5 shrink-0" />}
            <FitText>{label}</FitText>
        </Button>
    );
}
