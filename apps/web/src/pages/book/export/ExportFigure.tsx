import { t } from "@shogi/i18n";
import { positionsText } from "../open/text";

interface BookBoxProps {
    label: string;
    /** まだ分からなければ null。 */
    positions: number | null;
}

function BookBox({ label, positions }: BookBoxProps) {
    return (
        <span className="flex h-14 min-w-28 flex-col justify-center rounded-md bg-wafuu-washi-warm px-3 text-center">
            <span className="text-sm font-medium">{label}</span>
            {positions !== null && (
                <span className="text-xs text-wafuu-sumi-light">{positionsText(positions)}</span>
            )}
        </span>
    );
}

interface ExportFigureProps {
    original: number | null;
    result: number | null;
    /** 合流する足した手の数。 */
    moves: number;
    /** 値の無い手があるので、0 として計算することを添える。 */
    unscored: boolean;
}

/** 元の定跡と足した手から、新しい定跡ができる図。 */
export function ExportFigure({ original, result, moves, unscored }: ExportFigureProps) {
    return (
        <div className="flex flex-col gap-1">
            <div className="relative flex h-24 max-w-[30rem] items-start justify-between">
                <BookBox label={t("bookPage.export.original")} positions={original} />
                <svg
                    aria-hidden="true"
                    className="h-20 min-w-0 flex-1 text-wafuu-sumi"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    preserveAspectRatio="none"
                    viewBox="0 0 100 80"
                >
                    <path d="M4 28H100" vectorEffect="non-scaling-stroke" />
                    {moves > 0 && (
                        <path d="M50 72C50 44 58 28 76 28" vectorEffect="non-scaling-stroke" />
                    )}
                </svg>
                <span
                    aria-hidden="true"
                    className="mt-6 mr-2 h-0 w-0 border-y-4 border-l-8 border-y-transparent border-l-wafuu-sumi"
                />
                <BookBox label={t("bookPage.export.result")} positions={result} />
                <span className="absolute inset-x-0 bottom-0 text-center text-sm">
                    {moves > 0
                        ? t("bookPage.export.added", { n: moves })
                        : t("bookPage.export.addedNone")}
                </span>
            </div>
            <p className="flex flex-wrap gap-x-4 text-xs text-wafuu-sumi-light">
                <span>{t("bookPage.export.originalKept")}</span>
                {unscored && <span>{t("bookPage.export.unscoredNote")}</span>}
            </p>
        </div>
    );
}
