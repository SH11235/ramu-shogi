import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { Button } from "@shogi/ui/primitives/button";
import { undoCount } from "../added/entries";
import { undoLabel } from "../added/names";
import { useBookViewer } from "../viewer/context";
import { signed } from "../viewer/values";
import type { AddAction } from "./adding";

interface AddButtonProps {
    action: AddAction;
    /** 選んだ手。先後の印は付けない。 */
    move: string;
    busy: boolean;
    /** 足す・値を替える。 */
    onPress: () => void;
    onUndo: () => void;
}

/** 選んだ手を足す・値を替える・外す。できないときは、その理由。 */
export function AddButton({ action, move, busy, onPress, onUndo }: AddButtonProps) {
    const { groups } = useBookViewer().state.additions;
    if (action.kind === "derived" || action.kind === "readOnly") {
        return (
            <span className="min-w-0 text-balance text-right text-xs text-wafuu-sumi-light [word-break:auto-phrase]">
                {t(`bookPage.analyze.${action.kind}`)}
            </span>
        );
    }
    if (action.kind === "undo") {
        const { group, replacement } = action;
        const undo = undoLabel(undoCount(groups, group.id));
        const replace =
            replacement && t("bookPage.analyze.replace", { value: signed(replacement.value) });
        return (
            <>
                <span className="whitespace-nowrap font-medium">{move}</span>
                {replace && (
                    <Button
                        className="min-w-0 px-2"
                        aria-label={`${move} ${replace}`}
                        disabled={busy}
                        onClick={onPress}
                    >
                        <FitText>{replace}</FitText>
                    </Button>
                )}
                {/* 読みが進むと左のボタンが出入りする。こちらを右の端に置き、押す所を動かさない。 */}
                <Button
                    variant="outline"
                    className="min-w-0 px-2"
                    aria-label={`${move} ${undo}`}
                    disabled={busy}
                    onClick={onUndo}
                >
                    <FitText>{undo}</FitText>
                </Button>
            </>
        );
    }
    return (
        <Button
            className="min-w-0 px-3"
            disabled={busy || !action.ready}
            data-usage-action="book.add"
            onClick={onPress}
        >
            <FitText>
                {action.kind === "revise"
                    ? t("bookPage.analyze.revise", { move, value: signed(action.value) })
                    : action.through > 0
                      ? t("bookPage.analyze.addThrough", { n: action.through, move })
                      : t("bookPage.analyze.add", { move })}
            </FitText>
        </Button>
    );
}
