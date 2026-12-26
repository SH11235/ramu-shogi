import type { PositionState, StudyScore } from "@shogi/app-core";
import type { AheadMove, BookMove } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookNoValue, BookScore, FitText } from "@shogi/ui/components/book/BookText";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { convertPvToDisplay, formatBookMove, pvMoveText } from "@shogi/ui/notation/moveDisplay";
import type { ReactNode } from "react";
import { candidateLabels } from "../moves/labels";
import type { AnalysisRow as Row } from "./reading";

/** 列の名前の行と、手の行で同じ幅にする。 */
export const ANALYSIS_COLUMNS = "grid grid-cols-[5rem_3.25rem_3.25rem_minmax(0,1fr)] gap-x-2 px-2";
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

/** 列の名前は離れた行にあるので、読み上げでは値の前に添える。 */
function Named({ name, children }: { name: string; children: ReactNode }) {
    return (
        <>
            <span className="sr-only">{name}</span> {children}
        </>
    );
}

function BookValue({ book }: { book: BookMove | null }) {
    if (!book) {
        return (
            <span className="text-xs text-wafuu-sumi-light">{t("bookPage.analyze.absent")}</span>
        );
    }
    if (book.value === null) return <BookNoValue label={t("bookPage.moves.noValue")} />;
    return <BookScore value={book.value} />;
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
    /** 列の名前の行に出ている深さ。 */
    depth: number | undefined;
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
    depth,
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
                "relative flex items-center border-b border-border text-sm text-wafuu-sumi",
                // 欄の下の端に残っているときも、上の行との境が見えるようにする。
                selected
                    ? "-mt-px h-[calc(100%+1px)] border-t bg-wafuu-washi-warm before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-wafuu-sumi"
                    : "h-full",
            )}
        >
            <button
                type="button"
                data-analysis-row=""
                aria-pressed={selected}
                className={cn(
                    ANALYSIS_COLUMNS,
                    "h-full min-w-0 flex-1 scroll-my-13 cursor-pointer content-center items-center whitespace-nowrap text-left focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm",
                )}
                // マウスで選んだ行にフォーカスを移すと、検討を止める Space で次の手へ進んでしまう。
                onMouseDown={(event) => event.preventDefault()}
                onClick={onPress}
            >
                <span className={cn("font-medium", name.length < 6 && "text-base")}>
                    {name.length < 6 ? name : <FitText align="start">{name}</FitText>}
                </span>
                <span className="text-right">
                    {read && (
                        <Named name={t("bookPage.analyze.title")}>
                            <ReadScore score={read.score} />
                        </Named>
                    )}
                </span>
                <span className="text-right">
                    {/* 候補手が届くまでは、定跡に無いとは言わない。 */}
                    {known && (
                        <Named name={t("bookPage.analyze.book")}>
                            <BookValue book={book} />
                        </Named>
                    )}
                </span>
                <span className="flex h-4 flex-wrap items-center justify-end gap-x-1 overflow-hidden text-xs leading-4 before:-me-1 before:h-4 before:w-0">
                    {book && ahead && (
                        <span>
                            <Named name={t("bookPage.moves.ahead")}>{aheadText(ahead)}</Named>
                        </span>
                    )}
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
                        {/* 上位から外れた手には、前に読んだ値が残っている。 */}
                        {read.depth !== depth && (
                            <span className="pe-1.5">
                                {t("bookPage.analyze.depth", { n: read.depth })}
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
                className="size-10 shrink-0 cursor-pointer rounded-md text-xs text-wafuu-ai focus-visible:focus-ring-inset active:bg-muted/50 [@media(hover:hover)]:hover:bg-muted/50"
                onClick={onAdvance}
            >
                {t("bookPage.analyze.advance")}
            </button>
        </div>
    );
}
