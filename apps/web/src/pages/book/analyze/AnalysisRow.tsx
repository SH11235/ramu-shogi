import type { PositionState, StudyScore } from "@shogi/app-core";
import type { AheadMove, BookMove } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookScore, FitText } from "@shogi/ui/components/book/BookText";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { convertPvToDisplay, formatBookMove, pvMoveText } from "@shogi/ui/notation/moveDisplay";
import { candidateLabels } from "../moves/labels";
import type { AnalysisRow as Row } from "./reading";

/** 列の名前の行と、手の行で同じ幅にする。 */
export const ANALYSIS_COLUMNS = "grid grid-cols-[80px_52px_52px_minmax(0,1fr)] gap-x-2 px-2";
export const READ_ROW_HEIGHT = 52;
export const BOOK_ONLY_ROW_HEIGHT = 40;

function ReadScore({ score }: { score: StudyScore }) {
    if (score.kind === "cp") return <BookScore value={score.value} />;
    return (
        <span
            className={cn(
                "text-xs font-bold",
                score.winner === "sente" ? "text-wafuu-shu" : "text-wafuu-ai",
            )}
        >
            {t("bookPage.analyze.mate")}
            <span className="font-mono">{score.plies}</span>
        </span>
    );
}

function BookValue({ book, known }: { book: BookMove | null; known: boolean }) {
    // 候補手が届くまでは、定跡に無いとは言わない。
    if (!known) return null;
    if (book && book.value !== null) return <BookScore value={book.value} />;
    return (
        <span className="text-xs text-wafuu-sumi-light">
            {book ? t("bookPage.moves.noValue") : t("bookPage.analyze.absent")}
        </span>
    );
}

function aheadText({ count, end, mergePly }: AheadMove): string {
    const labels = candidateLabels();
    if (end === "merge" && mergePly !== undefined) return labels.merge(mergePly);
    if (end === "limit") return labels.limit;
    if (end === "repetition") return labels.repetition;
    return labels.count(count);
}

interface AnalysisRowProps {
    row: Row;
    position: PositionState;
    /** 候補手が届いている。 */
    known: boolean;
    ahead: AheadMove | undefined;
    selected: boolean;
    onPress: () => void;
    onAdvance: () => void;
}

export function AnalysisRow({
    row: { usi, read, book },
    position,
    known,
    ahead,
    selected,
    onPress,
    onAdvance,
}: AnalysisRowProps) {
    const notation = useMoveDisplayNotation();
    const name = formatBookMove(position, usi, notation);
    const pv = read ? convertPvToDisplay([usi, ...read.pv], position, notation).slice(1) : [];
    const changed =
        book?.origin === "added"
            ? t("bookPage.moves.added")
            : book?.origin === "revised"
              ? t("bookPage.moves.revised")
              : null;
    return (
        <div
            className={cn(
                "relative flex h-full items-center border-b border-border text-sm text-wafuu-sumi",
                selected &&
                    "bg-wafuu-washi-warm before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-wafuu-sumi",
            )}
        >
            <button
                type="button"
                data-analysis-row=""
                aria-pressed={selected}
                className={cn(
                    ANALYSIS_COLUMNS,
                    "h-full min-w-0 flex-1 cursor-pointer content-center items-center whitespace-nowrap text-left focus-visible:outline-none focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm",
                )}
                // マウスで選んだ行にフォーカスを移すと、検討を止める Space で次の手へ進んでしまう。
                onMouseDown={(event) => event.preventDefault()}
                onClick={onPress}
            >
                <span className={cn("font-medium", name.length < 6 && "text-base")}>
                    {name.length < 6 ? name : <FitText align="start">{name}</FitText>}
                </span>
                <span className="text-right">{read && <ReadScore score={read.score} />}</span>
                <span className="text-right">
                    <BookValue book={book} known={known} />
                </span>
                <span className="flex h-4 flex-wrap items-center justify-end gap-x-1 overflow-hidden text-xs leading-4 before:-me-1 before:h-4 before:w-0">
                    {book && ahead && <span>{aheadText(ahead)}</span>}
                    {changed && (
                        <span className="size-1.5 rounded-full bg-wafuu-sumi">
                            <span className="sr-only">{changed}</span>
                        </span>
                    )}
                </span>
                {read && (
                    <span className="col-span-4 flex h-4 flex-wrap content-start overflow-hidden text-xs leading-4 before:h-4 before:w-0">
                        {changed && (
                            <span aria-hidden="true" className="pe-1.5 font-medium">
                                {changed}
                            </span>
                        )}
                        {pv.map(({ displayText }, i) => (
                            <span key={read.pv.slice(0, i + 1).join(" ")} className="pe-1.5">
                                {pvMoveText(displayText)}
                            </span>
                        ))}
                    </span>
                )}
            </button>
            <button
                type="button"
                aria-label={`${name} ${t("bookPage.analyze.advance")}`}
                className="size-10 shrink-0 cursor-pointer rounded-md text-xs text-wafuu-ai focus-visible:outline-none focus-visible:focus-ring-inset active:bg-muted/50 [@media(hover:hover)]:hover:bg-muted/50"
                onClick={onAdvance}
            >
                {t("bookPage.analyze.advance")}
            </button>
        </div>
    );
}
