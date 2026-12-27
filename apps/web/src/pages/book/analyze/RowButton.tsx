import type { AddedGroup } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { Button } from "@shogi/ui/primitives/button";
import { undoCount } from "../added/entries";
import { undoLabel } from "../added/names";
import { useBookViewer } from "../viewer/context";
import { signed } from "../viewer/values";
import type { RowAction } from "./adding";

function labelOf(action: RowAction, groups: readonly AddedGroup[]): string {
    if (action.kind === "undo") return undoLabel(undoCount(groups, action.group.id));
    if (action.kind === "revise")
        return t("bookPage.analyze.replace", { value: signed(action.value) });
    const { length } = action.steps;
    return length > 1 ? t("bookPage.analyze.addMany", { n: length }) : t("bookPage.analyze.add");
}

interface RowButtonProps {
    action: RowAction;
    /** 行の手。 */
    move: string;
    busy: boolean;
    onPress: () => void;
    /** 行と同じく、ボタンを見ている間も盤に細い矢印を足す。 */
    onLook: (looking: boolean) => void;
}

/** 行の手を定跡に足す・値を替える・取り消すボタン。 */
export function RowButton({ action, move, busy, onPress, onLook }: RowButtonProps) {
    const label = labelOf(action, useBookViewer().state.additions.groups);
    const same = action.kind === "revise" && action.same;
    return (
        <Button
            variant="outline"
            // 並ぶ行のボタンどうしを離して見せ、押せる高さは 40px を保つ。
            className="relative h-8 w-23 px-1.5 text-xs after:absolute after:inset-x-0 after:-inset-y-1"
            aria-label={`${move} ${label}`}
            data-usage-action={action.kind === "undo" ? undefined : "book.add"}
            // 足している間に使えなくすると、キーで押したときにフォーカスを失う。
            aria-busy={busy}
            disabled={same}
            {...lookHandlers(onLook)}
            // マウスで押したボタンにフォーカスが移ると、続けて押した Space が、検討を止めずにもう一度押す。
            onMouseDown={(event) => event.preventDefault()}
            onClick={({ detail }) => {
                // 2 度続けて押したときに、足したばかりの手を取り消さない。
                if (!busy && !(action.kind === "undo" && detail > 1)) onPress();
            }}
        >
            <FitText>{label}</FitText>
        </Button>
    );
}
