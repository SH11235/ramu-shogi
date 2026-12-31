import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { ShogiBoard } from "@shogi/ui/components/shogi-board";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { usageClient } from "../platform/usage";
import { loadTsumeDay } from "./dailyTsume";
import { PawMark } from "./PawMark";
import { TsumeBoard } from "./TsumeBoard";
import { TSUME_BOARD_CLASS, TSUME_HAND_ROW_CLASS, TSUME_NOTE_ROW_CLASS } from "./tsumeLayout";
import { TSUME_LENGTHS, type TsumeLength } from "./tsumeLengths";
import type { TsumeProblem } from "./tsumePlay";
import type { TsumeMark } from "./useTsumeProgress";

const EMPTY_GRID = Array.from({ length: 9 }, (_, row) =>
    Array.from({ length: 9 }, (_, column) => ({ id: `${row}-${column}`, piece: null })),
);

/** 手数の読み上げ。解いた印と挑戦中の印は絵なので言葉でも伝える */
const lengthLabel = (count: TsumeLength, mark: TsumeMark | null): string => {
    if (mark === "solved") return t("tsume.solvedLengthShort", { count });
    if (mark === "tried") return t("tsume.triedLengthShort", { count });
    return t("tsume.lengthShort", { count });
};

interface TsumeAttempt {
    /** 詰まない手を指した回数 */
    misses: number;
    answerSeen: boolean;
}

/** ページを開いている間の、問題ごとの挑戦。トップと詰将棋の画面を行き来しても引き継ぐ */
const attempts = new Map<string, TsumeAttempt>();
const attemptOf = (day: number, length: TsumeLength): TsumeAttempt => {
    const key = `${day}-${length}`;
    const attempt = attempts.get(key) ?? { misses: 0, answerSeen: false };
    attempts.set(key, attempt);
    return attempt;
};

interface TsumePracticeProps {
    day: number;
    length: TsumeLength;
    onLengthChange: (length: TsumeLength) => void;
    /** 出題した画面と、今日の問題か。利用状況の集計で分ける */
    usage: { place: "home" | "tsume"; day: "today" | "past" };
    markOf: (length: TsumeLength) => TsumeMark | null;
    onMark: (length: TsumeLength, mark: TsumeMark) => void;
    /** その日の 3 問を解き終えたあとに出す操作 */
    finished: (variant: "default" | "ghost") => ReactNode;
    /** 手数の行に添える見出し。幅 1024px 未満では手数の左に並べ、それ以上では上に置く */
    heading: ReactNode;
}

/** 1 日分の詰将棋。手数を選び、その場で解く */
export function TsumePractice({
    day,
    length,
    onLengthChange,
    usage,
    markOf,
    onMark,
    finished,
    heading,
}: TsumePracticeProps): ReactElement {
    const [loaded, setLoaded] = useState<{
        day: number;
        problems: Record<TsumeLength, TsumeProblem>;
    } | null>(null);
    const [failedDay, setFailedDay] = useState<number | null>(null);
    const failed = failedDay === day;
    const lengths = useRef<HTMLDivElement>(null);
    const buttonsChangedAtRef = useRef(Number.NEGATIVE_INFINITY);
    const moveNotation = useMoveDisplayNotation();

    useEffect(() => {
        if (failed) return;
        const abort = new AbortController();
        loadTsumeDay(day, abort.signal).then(
            (problems) => !abort.signal.aborted && setLoaded({ day, problems }),
            (error) => {
                if (abort.signal.aborted) return;
                console.error("詰将棋を読み込めませんでした", error);
                setFailedDay(day);
            },
        );
        return () => abort.abort();
    }, [day, failed]);

    const problem = loaded?.day === day ? loaded.problems[length] : null;
    const nextLength = TSUME_LENGTHS.find((n) => n !== length && markOf(n) !== "solved");

    return (
        <div className="flex flex-col gap-1.5 lg:gap-2 landscape-phone:contents">
            <div className="flex gap-2 lg:flex-col lg:gap-3 landscape-phone:col-start-2 landscape-phone:max-[659px]:flex-wrap">
                {heading}
                <div
                    ref={lengths}
                    className="@container/lengths flex min-w-0 flex-1 gap-1.5 max-[359px]:gap-1 landscape-phone:max-[659px]:basis-full"
                >
                    {TSUME_LENGTHS.map((n) => (
                        <button
                            key={n}
                            type="button"
                            aria-pressed={n === length}
                            aria-label={lengthLabel(n, markOf(n))}
                            onClick={() => onLengthChange(n)}
                            className={cn(
                                "relative flex min-h-9 min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-md border text-sm text-wafuu-sumi transition-colors @max-[10rem]/lengths:text-xs @max-[12.25rem]/lengths:[&:lang(en)]:text-xs @max-[12.25rem]/lengths:[&:lang(en)]:tracking-tight",
                                n === length
                                    ? "border-wafuu-sumi bg-wafuu-washi-warm font-semibold @max-[10rem]/lengths:font-medium"
                                    : "border-border hover:bg-wafuu-washi-warm",
                            )}
                        >
                            {t("tsume.lengthShort", { count: n })}
                            {/* 印が付いても手数の文字を動かさないよう、重ねて置く */}
                            <PawMark
                                mark={markOf(n)}
                                className="absolute right-0.5 top-0.5 h-2.5 w-3 lg:inset-y-0 lg:right-2 lg:my-auto lg:h-3.5 lg:w-4"
                            />
                        </button>
                    ))}
                </div>
            </div>
            {problem ? (
                <TsumeBoard
                    key={`${day}-${length}`}
                    problem={problem}
                    onMiss={() => {
                        attemptOf(day, length).misses++;
                    }}
                    onTry={(by) => {
                        if (by === "answer") attemptOf(day, length).answerSeen = true;
                        if (markOf(length)) return;
                        onMark(length, "tried");
                        usageClient.track("tsume_start", { ...usage, length: String(length), by });
                    }}
                    onSolved={() => {
                        if (markOf(length) === "solved") return;
                        onMark(length, "solved");
                        const { answerSeen, misses } = attemptOf(day, length);
                        usageClient.track("tsume_solved", {
                            ...usage,
                            length: String(length),
                            answer: answerSeen ? "seen" : "unseen",
                            misses,
                        });
                    }}
                    changedAtRef={buttonsChangedAtRef}
                    onLeave={() => lengths.current?.querySelector("button")?.focus()}
                    next={(solvedByUser) => {
                        const variant = solvedByUser ? "default" : "ghost";
                        return nextLength ? (
                            <Button
                                size="sm"
                                variant={variant}
                                className="max-lg:px-2"
                                data-usage-action="tsume.next"
                                onClick={() => onLengthChange(nextLength)}
                            >
                                {t("tsume.next")}
                            </Button>
                        ) : (
                            finished(variant)
                        );
                    }}
                />
            ) : (
                <div className="flex flex-col landscape-phone:contents">
                    <div aria-hidden inert className={TSUME_BOARD_CLASS}>
                        <ShogiBoard
                            readOnly
                            grid={EMPTY_GRID}
                            showBoardLabels
                            balanceBottomLabelSpace={false}
                            moveNotation={moveNotation}
                        />
                    </div>
                    <div className={cn(TSUME_HAND_ROW_CLASS, "justify-end gap-2 text-sm")}>
                        {failed && (
                            <>
                                <span role="alert">{t("tsume.loadFailed")}</span>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setFailedDay(null)}
                                >
                                    {t("common.retryButton")}
                                </Button>
                            </>
                        )}
                    </div>
                    <div className={TSUME_NOTE_ROW_CLASS} />
                </div>
            )}
        </div>
    );
}
