import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { ARROW_STYLE, type RecommendedArrowEmphasis } from "../shogi-board-arrows";

const SWATCH_PATH: Record<RecommendedArrowEmphasis, string> = {
    primary: "M0 3.4 L13 3.4 L13 0.5 L20 5 L13 9.5 L13 6.6 L0 6.6 Z",
    secondary: "M0 4 L14 4 L14 1.6 L20 5 L14 8.4 L14 6 L0 6 Z",
    faint: "M0 4.4 L15 4.4 L15 2.8 L20 5 L15 7.2 L15 5.6 L0 5.6 Z",
    review: "M0 3.8 L13 3.8 L13 1.2 L20 5 L13 8.8 L13 6.2 L0 6.2 Z",
};

/** 盤の第一候補の矢印と同じ色の、次の手を指す言葉。盤に矢印が無ければ、色も見本も付けない。 */
export function StudyNextMoveLabel({
    showsArrow,
    afterVerdict = false,
    className,
}: {
    /** 盤に第一候補の矢印を出しているか。 */
    showsArrow: boolean;
    /** 指した手の判定と並べるか。指した手の代わりの手と読み違えないよう、その次の手だと言う。 */
    afterVerdict?: boolean;
    className?: string;
}): ReactElement {
    return (
        <span
            data-study-next-move=""
            className={cn(
                "inline-flex shrink-0 items-center gap-1 whitespace-nowrap",
                showsArrow ? "font-medium text-study-best" : "text-wafuu-sumi-light",
                className,
            )}
        >
            {showsArrow && <StudyArrowSwatch emphasis="primary" />}
            {afterVerdict
                ? t("study.boardArrow.bestReplyLabel")
                : t("study.boardArrow.bestShortLabel")}
        </span>
    );
}

/** 盤の矢印と同じ色・太さ・濃さの小さな矢印。どの矢印がどの候補かを示す。 */
export function StudyArrowSwatch({
    emphasis,
}: {
    emphasis: RecommendedArrowEmphasis;
}): ReactElement {
    return (
        <svg
            aria-hidden="true"
            data-arrow-swatch={emphasis}
            viewBox="0 0 20 10"
            className="h-2.5 w-5 shrink-0 self-center fill-study-best"
            fillOpacity={ARROW_STYLE[emphasis].opacity}
        >
            <path d={SWATCH_PATH[emphasis]} />
        </svg>
    );
}
