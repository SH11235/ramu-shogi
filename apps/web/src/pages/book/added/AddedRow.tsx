import type { AddedStatus } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookNoValue, BookScore, FitText } from "@shogi/ui/components/book/BookText";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { ROW_BUTTON_CLASS } from "../viewer/rowButton";
import { signed } from "../viewer/values";
import { undoLabel } from "./names";

export const ROW_HEIGHT = 56;
export const FILE_HEIGHT = 44;

/** `status` がまだ無い手は、読み込んだ値がそのまま使われるとは限らないので、分かるまで空けておく。 */
type Shown = AddedStatus | "pending" | "unchecked";

interface ValueProps {
    shown: Shown;
    /** 評価値を先の手から決められず、書き出すまで分からない。 */
    skipped: boolean;
}

function Value({ shown, skipped }: ValueProps) {
    if (shown === "pending") return null;
    const value = shown === "unchecked" ? null : shown.value;
    if (value === null) {
        return skipped ? (
            <span className="text-xs text-wafuu-sumi-light">
                {t("bookPage.added.settledOnExport")}
            </span>
        ) : (
            <BookNoValue label={t("bookPage.moves.noValue")} />
        );
    }
    const before = shown === "unchecked" ? null : shown.before;
    const old = before?.value ?? null;
    return (
        <span className="inline-flex items-baseline gap-1.5">
            {old !== null && old !== value && (
                <span className="font-mono text-wafuu-sumi-light">{signed(old)} →</span>
            )}
            <BookScore value={value} />
        </span>
    );
}

/** 元の定跡と比べた、その手の種類。元の定跡にある手は、値を替えても、先の手から決まる値に戻ることがある。 */
function kindOf(shown: Shown): string | null {
    if (shown === "pending") return null;
    if (shown === "unchecked" || shown.before === null) return t("bookPage.added.kind.added");
    return shown.before.value === shown.value
        ? t("bookPage.added.kind.same")
        : t("bookPage.added.kind.revised");
}

interface MoveRowProps extends ValueProps {
    /** `角換わり 13手目`。 */
    place: string;
    /** 同じ番号の別の局面があるときに添える、1 つ前の手。 */
    after: string | null;
    move: string;
    /** 盤に出ている手。 */
    current: boolean;
    /** 取り消すと消える手の数。取り消すボタンの無い行は null。 */
    undo: number | null;
    locked: boolean;
    /** 場所と手を上下 2 段に分ける。狭い欄で、手の名前が消えないようにする。 */
    stacked: boolean;
    onOpen: () => void;
    onUndo: () => void;
}

/** 足した手の 1 行。押すと、その手を指した局面へ移る。 */
export function MoveRow({
    place,
    after,
    move,
    shown,
    skipped,
    current,
    undo,
    locked,
    stacked,
    onOpen,
    onUndo,
}: MoveRowProps) {
    const kind = kindOf(shown);
    const outside = shown !== "pending" && shown !== "unchecked" && !shown.connected;
    const note = outside ? t("bookPage.added.disconnected") : after;
    const value = <Value shown={shown} skipped={skipped} />;
    return (
        <div
            className={cn(
                "flex h-full items-center border-b border-border text-sm text-wafuu-sumi",
                current && "bg-wafuu-washi-warm",
            )}
        >
            <button
                type="button"
                aria-current={current ? "true" : undefined}
                className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 px-2 text-left md:px-3 focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm"
                onClick={onOpen}
            >
                {stacked ? (
                    <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-xs text-wafuu-sumi-light">
                            {place}
                            {note && <span className="ml-2">{note}</span>}
                        </span>
                        <span className="flex items-baseline gap-2">
                            <span className="shrink-0 text-base font-medium">{move}</span>
                            <span className="min-w-0 flex-1 truncate text-xs text-wafuu-sumi-light">
                                {kind}
                            </span>
                            {value}
                        </span>
                    </span>
                ) : (
                    <>
                        <span className="flex w-40 shrink-0 flex-col text-xs text-wafuu-sumi-light">
                            <span>{place}</span>
                            {note && <span className="truncate">{note}</span>}
                        </span>
                        <span className="w-20 shrink-0 text-xs text-wafuu-sumi-light">{kind}</span>
                        {/* 広い欄でも、値は手のすぐ右に置く。 */}
                        <span className="min-w-0 max-w-32 flex-1 truncate text-base font-medium">
                            {move}
                        </span>
                        <span className="min-w-28 shrink-0 text-right">{value}</span>
                    </>
                )}
            </button>
            <RowAction>
                {undo !== null && (
                    <Button
                        variant="outline"
                        className={ROW_BUTTON_CLASS}
                        aria-label={`${move} ${undoLabel(undo)}`}
                        disabled={locked}
                        onClick={onUndo}
                    >
                        <FitText>{undoLabel(undo)}</FitText>
                    </Button>
                )}
            </RowAction>
        </div>
    );
}

/** 行の右端の操作。字の長さで、手と値の列がずれないように幅を決めておく。 */
function RowAction({ children }: { children: ReactNode }) {
    return <span className="flex w-26 shrink-0 justify-end pr-2 md:w-27 md:pr-3">{children}</span>;
}

interface FileRowProps {
    count: number;
    undo: number;
    locked: boolean;
    onUndo: () => void;
}

/** ファイルから読み込んだ手の見出し。 */
export function FileRow({ count, undo, locked, onUndo }: FileRowProps) {
    const title = t("bookPage.added.file", { n: count });
    return (
        <div className="flex h-full items-center border-b border-border text-sm text-wafuu-sumi">
            <span className="min-w-0 flex-1 truncate px-2 font-medium md:px-3">{title}</span>
            <RowAction>
                <Button
                    variant="outline"
                    className={ROW_BUTTON_CLASS}
                    aria-label={`${title} ${undoLabel(undo)}`}
                    disabled={locked}
                    onClick={onUndo}
                >
                    <FitText>{undoLabel(undo)}</FitText>
                </Button>
            </RowAction>
        </div>
    );
}

interface RemovedRowProps {
    message: string;
    locked: boolean;
    onRestore: () => void;
}

/** 取り消した手があった所。 */
export function RemovedRow({ message, locked, onRestore }: RemovedRowProps) {
    return (
        <div className="flex h-full items-center border-b border-border text-sm text-wafuu-sumi-light">
            <span className="min-w-0 flex-1 truncate px-2 md:px-3">{message}</span>
            <RowAction>
                <Button
                    variant="outline"
                    className={ROW_BUTTON_CLASS}
                    aria-label={`${message} ${t("bookPage.added.restore")}`}
                    disabled={locked}
                    onClick={onRestore}
                >
                    <FitText>{t("bookPage.added.restore")}</FitText>
                </Button>
            </RowAction>
        </div>
    );
}
