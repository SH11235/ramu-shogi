import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { FirstIcon, LastIcon, NextIcon, PrevIcon } from "../kifu-navigation-icons";
import { BookScore, FitText } from "./BookText";

/** 検討を始めたことを数える。止めたときは数えない。 */
const ANALYZE = { usageAction: "book.analyze" };

export interface BookNavigationProps {
    ply: number;
    startPly?: number;
    total: number;
    /** いまの手。手順の始まりなら、どんな局面か。 */
    move: string;
    value: number | null;
    known: boolean;
    analyzing: boolean;
    /** 検討のボタンを、画面でいちばん目立たせる。 */
    analysisFirst?: boolean;
    /** 手と評価値を 2 段にし、反転を出さない。幅 500px 未満で使う。 */
    compact?: boolean;
    onPlySelect: (ply: number) => void;
    onFlip: () => void;
    onAnalysis: () => void;
    labels: {
        first: string;
        prev: string;
        next: string;
        last: string;
        ply: (n: number) => string;
        outside: string;
        noValue: string;
        analyze: string;
        analyzeShort: string;
        stop: string;
    };
}

export function BookNavigation({
    ply,
    startPly = 0,
    total,
    move,
    value,
    known,
    analyzing,
    analysisFirst = false,
    compact = false,
    onPlySelect,
    onFlip,
    onAnalysis,
    labels,
}: BookNavigationProps) {
    const score =
        value === null ? (
            <span className="text-xs text-wafuu-sumi-light">
                {known ? labels.noValue : labels.outside}
            </span>
        ) : (
            <BookScore value={value} />
        );
    const controls =
        "flex h-10 w-11 shrink-0 items-center justify-center rounded-md enabled:cursor-pointer active:bg-wafuu-washi-warm disabled:opacity-30";
    const back = (
        <>
            <button
                type="button"
                className={controls}
                aria-label={labels.first}
                disabled={ply <= startPly}
                onClick={() => onPlySelect(startPly)}
            >
                <FirstIcon className="size-5" />
            </button>
            <button
                type="button"
                className={controls}
                aria-label={labels.prev}
                disabled={ply <= startPly}
                onClick={() => onPlySelect(ply - 1)}
            >
                <PrevIcon className="size-5" />
            </button>
        </>
    );
    const forward = (
        <>
            <button
                type="button"
                className={controls}
                aria-label={labels.next}
                disabled={ply >= total}
                onClick={() => onPlySelect(ply + 1)}
            >
                <NextIcon className="size-5" />
            </button>
            <button
                type="button"
                className={controls}
                aria-label={labels.last}
                disabled={ply >= total}
                onClick={() => onPlySelect(total)}
            >
                <LastIcon className="size-5" />
            </button>
        </>
    );
    const caption = (short: boolean) => (
        <span className={cn("flex items-center", compact ? "gap-1" : "gap-2")}>
            <span className="font-mono">
                {short ? ply : compact ? labels.ply(ply) : `${ply} / ${total}`}
            </span>
            {move}
            {!compact && score}
        </span>
    );
    return (
        <div
            className={cn(
                "flex w-full items-center text-sm text-wafuu-sumi",
                compact ? "h-[46px] px-2" : "h-11",
            )}
        >
            {back}
            {!compact && forward}
            <div
                className={cn(
                    "flex min-w-0 flex-1 flex-col items-center overflow-hidden leading-5",
                    move.replace(/^[☗☖]/, "").length >= 5 && "text-xs",
                )}
            >
                <FitText short={caption(true)}>{caption(false)}</FitText>
                {compact && score}
            </div>
            {compact ? (
                forward
            ) : (
                <button type="button" className={controls} onClick={onFlip}>
                    {t("match.pcBoard.flipButton")}
                </button>
            )}
            <button
                type="button"
                className={cn(
                    "h-10 shrink-0 cursor-pointer rounded-md border",
                    compact ? "w-[60px]" : "w-20",
                    analysisFirst
                        ? "border-wafuu-shu bg-wafuu-shu text-wafuu-shu-fg"
                        : "border-border active:bg-wafuu-washi-warm",
                )}
                data-usage-action={analyzing ? undefined : ANALYZE.usageAction}
                onClick={onAnalysis}
            >
                {analyzing ? labels.stop : compact ? labels.analyzeShort : labels.analyze}
            </button>
        </div>
    );
}
