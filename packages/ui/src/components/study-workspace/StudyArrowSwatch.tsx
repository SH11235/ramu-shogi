import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import type { ShogiBoardArrowEmphasis } from "../shogi-board-arrows";

const ARROW_SWATCH: Record<ShogiBoardArrowEmphasis, { path: string; opacity: number }> = {
    primary: { path: "M0 3.4 L13 3.4 L13 0.5 L20 5 L13 9.5 L13 6.6 L0 6.6 Z", opacity: 0.8 },
    secondary: { path: "M0 4 L14 4 L14 1.6 L20 5 L14 8.4 L14 6 L0 6 Z", opacity: 0.45 },
    faint: { path: "M0 4.4 L15 4.4 L15 2.8 L20 5 L15 7.2 L15 5.6 L0 5.6 Z", opacity: 0.35 },
    review: { path: "M0 3.8 L13 3.8 L13 1.2 L20 5 L13 8.8 L13 6.2 L0 6.2 Z", opacity: 0.85 },
};

/** 盤の第一候補の矢印と同じ色の、次の手を指す言葉。盤に矢印が無ければ、色も見本も付けない。 */
export function StudyNextMoveLabel({
    arrowSide,
    className,
}: {
    /** 盤に出している第一候補の矢印の、指す側。 */
    arrowSide: "sente" | "gote" | null;
    className?: string;
}): ReactElement {
    return (
        <span
            data-study-next-move=""
            className={cn(
                "inline-flex shrink-0 items-center gap-1 whitespace-nowrap",
                arrowSide === null
                    ? "text-wafuu-sumi-light"
                    : arrowSide === "sente"
                      ? "font-medium text-wafuu-shu"
                      : "font-medium text-wafuu-ai",
                className,
            )}
        >
            {arrowSide && <StudyArrowSwatch emphasis="primary" side={arrowSide} />}
            {t("study.boardArrow.nextShortLabel")}
        </span>
    );
}

/** 盤の矢印と同じ色・太さ・濃さの小さな矢印。どの矢印がどの候補かを示す。 */
export function StudyArrowSwatch({
    emphasis,
    side,
}: {
    emphasis: ShogiBoardArrowEmphasis;
    side: "sente" | "gote";
}): ReactElement {
    return (
        <svg
            aria-hidden="true"
            data-arrow-swatch={emphasis}
            viewBox="0 0 20 10"
            className={cn(
                "h-2.5 w-5 shrink-0 self-center",
                emphasis === "review"
                    ? "fill-study-best"
                    : side === "sente"
                      ? "fill-wafuu-shu"
                      : "fill-wafuu-ai",
            )}
            fillOpacity={ARROW_SWATCH[emphasis].opacity}
        >
            <path d={ARROW_SWATCH[emphasis].path} />
        </svg>
    );
}
