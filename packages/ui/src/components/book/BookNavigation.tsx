import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { FirstIcon, LastIcon, NextIcon, PrevIcon } from "../kifu-navigation-icons";
import { BookNoValue, BookScore, FitText } from "./BookText";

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
        value !== null ? (
            <BookScore value={value} />
        ) : known ? (
            <BookNoValue label={labels.noValue} />
        ) : (
            <span className="text-xs text-wafuu-sumi-light">{labels.outside}</span>
        );
    const controls =
        "flex h-10 w-11 items-center justify-center rounded-md not-aria-disabled:cursor-pointer not-aria-disabled:active:bg-wafuu-washi-warm aria-disabled:opacity-30";
    const step = (label: string, Icon: typeof NextIcon, enabled: boolean, to: number) => (
        <button
            type="button"
            className={controls}
            aria-label={label}
            // `disabled` にすると、端まで送ったところでフォーカスが外れる。
            aria-disabled={!enabled}
            onClick={() => enabled && onPlySelect(to)}
        >
            <Icon className="size-5" />
        </button>
    );
    const back = (
        <>
            {step(labels.first, FirstIcon, ply > startPly, startPly)}
            {step(labels.prev, PrevIcon, ply > startPly, ply - 1)}
        </>
    );
    const forward = (
        <>
            {step(labels.next, NextIcon, ply < total, ply + 1)}
            {step(labels.last, LastIcon, ply < total, total)}
        </>
    );
    const caption = (short: boolean) => (
        <span className={cn("flex items-center", compact ? "gap-1" : "gap-2")}>
            <span className={cn((short || !compact) && "font-mono")}>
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
                compact ? "h-11.5 px-2" : "h-11",
            )}
        >
            {back}
            {!compact && forward}
            <div
                className={cn(
                    "flex min-w-18 flex-1 flex-col items-center overflow-hidden leading-5",
                    move.replace(/^[☗☖]/, "").length >= 5 && "text-xs",
                )}
            >
                <FitText short={caption(true)}>{caption(false)}</FitText>
                {compact && score}
            </div>
            {compact ? (
                forward
            ) : (
                <button type="button" className={cn(controls, "shrink-0")} onClick={onFlip}>
                    {t("match.pcBoard.flipButton")}
                </button>
            )}
            <button
                type="button"
                className={cn(
                    "h-10 shrink-0 cursor-pointer rounded-md border",
                    compact ? "w-15" : "w-20",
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
