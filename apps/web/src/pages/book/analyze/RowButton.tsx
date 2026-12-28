import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { UndoIcon } from "@shogi/ui/components/line-icons";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { ROW_BUTTON_CLASS } from "../viewer/rowButton";
import { signed } from "../viewer/values";
import type { RowActions, RowPut, RowUndo } from "./adding";
import { usePressed } from "./usePressed";

/** 押すと定跡に入る値。 */
const valueIn = (put: RowPut) =>
    signed((put.kind === "add" ? put.lands : null) ?? put.steps.at(-1)?.value ?? 0);

function putText(put: RowPut, slim: boolean): string {
    const value = valueIn(put);
    if (put.kind === "revise") {
        return slim ? t("bookPage.analyze.reviseShort") : t("bookPage.analyze.revise", { value });
    }
    const n = put.steps.length;
    return slim ? t("bookPage.analyze.addShort", { n }) : t("bookPage.analyze.addAs", { n, value });
}

const undoText = ({ count: n }: RowUndo) =>
    n > 1 ? t("bookPage.added.undoAll", { n }) : t("bookPage.added.undo");

/** 行の右端に置く物の幅。何も置かなければ 0。広い行では、ボタンが 2 つでも 1 つでも同じ幅にする。 */
export function actionsWidth({ put, undo, isDerived }: RowActions, slim: boolean): number {
    if (put && undo && slim) return undo.count > 1 ? 100 : 84;
    if (put || undo) return slim ? 52 : 104;
    return isDerived ? 64 : 0;
}

const ADD = { usageAction: "book.add" };

interface PressButtonProps<T> {
    now: T;
    /** 押した内容と、続けて押した回数。 */
    onPress: (pressed: T, count: number) => void;
    label: (shown: T) => string;
    className?: string;
    variant: "outline" | "ghost";
    disabled?: (shown: T) => boolean;
    usageAction?: string;
    busy: boolean;
    locked: boolean;
    onLook: (looking: boolean) => void;
    children: (shown: T) => ReactNode;
}

/** 中身の替わり続けるボタン。押し下げてから離すまでは、押したときの中身のままにする。 */
function PressButton<T>(props: PressButtonProps<T>) {
    const { now, onPress, label, className, variant, disabled, busy, locked, children } = props;
    const { shown, handlers } = usePressed(now, {
        locked,
        onPress: (pressed, count) => !busy && onPress(pressed, count),
    });
    const look = lookHandlers(props.onLook);
    return (
        <Button
            variant={variant}
            className={cn(ROW_BUTTON_CLASS, "w-auto shrink-0", className)}
            aria-label={label(shown)}
            data-usage-action={props.usageAction}
            // 足している間に使えなくすると、キーで押したときにフォーカスを失う。
            aria-busy={busy}
            aria-disabled={locked || undefined}
            disabled={disabled?.(shown)}
            {...look}
            {...handlers}
            onPointerLeave={(event) => {
                look.onPointerLeave(event);
                handlers.onPointerLeave(event);
            }}
        >
            {children(shown)}
        </Button>
    );
}

interface RowButtonsProps extends Pick<PressButtonProps<unknown>, "busy" | "onLook"> {
    actions: RowActions;
    /** 行の手。 */
    move: string;
    /** 狭い行。値は同じ行に出ているので、することだけを書く。 */
    slim?: boolean;
    /** 足した手しか無い局面で、足した手より良い手。 */
    better: boolean;
    /** 行が動いているか、動いたばかりなので、押しても受け付けない。 */
    locked: boolean;
    onPut: (put: RowPut) => void;
    onUndo: (undo: RowUndo) => void;
}

/** 行の手を定跡に足す・値を替えるボタンと、取り消すボタン。先の手から値が決まる手では、代わりにそう書く。 */
export function RowButtons(props: RowButtonsProps) {
    const { actions, move, slim = false, better, onPut, onUndo, ...shared } = props;
    const { put, undo, isDerived } = actions;
    const main = slim ? "w-13" : put && undo ? "min-w-0 flex-1" : "w-26";
    // 取り消すボタンと並ぶ所にも、値は書かない。
    const isShort = slim || undo !== null;
    return (
        <span className={cn("flex items-center gap-1", !slim && put && undo && "w-26")}>
            {undo && (
                <PressButton
                    {...shared}
                    now={undo}
                    variant="outline"
                    className={put ? (undo.count > 1 ? "w-11" : "w-7") : main}
                    label={(shown) => `${move} ${undoText(shown)}`}
                    // 2 度続けて押したときに、足したばかりの手を取り消さない。
                    onPress={(pressed, count) => count <= 1 && onUndo(pressed)}
                >
                    {(shown) => (
                        <>
                            {(put || (!slim && shown.count === 1)) && (
                                <UndoIcon className="size-3.5 shrink-0" />
                            )}
                            {put
                                ? shown.count > 1 && t("bookPage.added.count", { n: shown.count })
                                : slim
                                  ? t("bookPage.added.undo")
                                  : undoText(shown)}
                        </>
                    )}
                </PressButton>
            )}
            {put && (
                <PressButton
                    {...shared}
                    now={put}
                    variant={put.kind === "add" ? "outline" : "ghost"}
                    className={cn(
                        main,
                        better && "border-wafuu-shu font-semibold text-wafuu-shu",
                        put.kind === "revise" && "bg-wafuu-washi-warm/60",
                    )}
                    label={(shown) => `${move} ${putText(shown, false)}`}
                    disabled={(shown) => shown.kind === "revise" && shown.same}
                    usageAction={ADD.usageAction}
                    onPress={onPut}
                >
                    {(shown) => putText(shown, isShort)}
                </PressButton>
            )}
            {!put && !undo && isDerived && (
                <span className="text-xs text-wafuu-sumi-light">
                    {t("bookPage.added.fromLater")}
                </span>
            )}
        </span>
    );
}
