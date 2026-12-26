import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import type { AddAction } from "./adding";

interface AddButtonProps {
    action: AddAction;
    /** 選んだ手。先後の印は付けない。 */
    move: string;
    busy: boolean;
    onPress: () => void;
}

const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);

/** 選んだ手を足す・値を替える・取り消す。できないときは、その理由。 */
export function AddButton({ action, move, busy, onPress }: AddButtonProps) {
    if (action.kind === "derived" || action.kind === "readOnly") {
        return (
            <span className="min-w-0 text-right text-xs text-wafuu-sumi-light">
                {t(`bookPage.analyze.${action.kind}`)}
            </span>
        );
    }
    if (action.kind === "undo") {
        return (
            <Button variant="outline" disabled={busy} onClick={onPress}>
                {t("bookPage.added.undo")}
            </Button>
        );
    }
    return (
        <Button
            className="px-3"
            disabled={busy || !action.ready}
            data-usage-action="book.add"
            onClick={onPress}
        >
            {action.kind === "revise"
                ? t("bookPage.analyze.replace", { value: signed(action.value) })
                : action.through > 0
                  ? t("bookPage.analyze.addThrough", { n: action.through, move })
                  : t("bookPage.analyze.add", { move })}
        </Button>
    );
}
