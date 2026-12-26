import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { Button } from "@shogi/ui/primitives/button";
import type { AddAction } from "./adding";

interface AddButtonProps {
    action: AddAction;
    /** 選んだ手。先後の印は付けない。 */
    move: string;
    busy: boolean;
    onPress: () => void;
    onReplace: () => void;
}

const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);

/** 選んだ手を足す・値を替える・外す。できないときは、その理由。 */
export function AddButton({ action, move, busy, onPress, onReplace }: AddButtonProps) {
    if (action.kind === "derived" || action.kind === "readOnly") {
        return (
            <span className="min-w-0 text-balance text-right text-xs text-wafuu-sumi-light [word-break:auto-phrase]">
                {t(`bookPage.analyze.${action.kind}`)}
            </span>
        );
    }
    if (action.kind === "undo") {
        const { replacement } = action;
        return (
            <>
                <Button variant="outline" className="px-3" disabled={busy} onClick={onPress}>
                    {t("bookPage.added.undo")}
                </Button>
                {replacement && (
                    <Button className="px-3" disabled={busy} onClick={onReplace}>
                        {t("bookPage.analyze.replace", { value: signed(replacement.value) })}
                    </Button>
                )}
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
                    ? t("bookPage.analyze.replace", { value: signed(action.value) })
                    : action.through > 0
                      ? t("bookPage.analyze.addThrough", { n: action.through, move })
                      : t("bookPage.analyze.add", { move })}
            </FitText>
        </Button>
    );
}
