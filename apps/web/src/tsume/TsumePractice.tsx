import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { ShogiBoard } from "@shogi/ui/components/shogi-board";
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { usageClient } from "../platform/usage";
import { loadTsumeDay } from "./dailyTsume";
import { PawMark } from "./PawMark";
import { TsumeBoard } from "./TsumeBoard";
import { TSUME_LENGTHS, type TsumeLength } from "./tsumeLengths";
import type { TsumeProblem } from "./tsumePlay";
import type { TsumeMark } from "./useTsumeProgress";

const EMPTY_GRID = Array.from({ length: 9 }, (_, row) =>
    Array.from({ length: 9 }, (_, column) => ({ id: `${row}-${column}`, piece: null })),
);

/** 手数の読み上げ。解いた印と挑戦中の印は絵なので言葉でも伝える */
const lengthLabel = (count: TsumeLength, mark: TsumeMark | null): string => {
    if (mark === "solved") return t("tsume.solvedLength", { count });
    if (mark === "tried") return t("tsume.triedLength", { count });
    return t("tsume.length", { count });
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
    className?: string;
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
    className,
}: TsumePracticeProps): ReactElement {
    const [loaded, setLoaded] = useState<{
        day: number;
        problems: Record<TsumeLength, TsumeProblem>;
    } | null>(null);
    const [failedDay, setFailedDay] = useState<number | null>(null);
    const failed = failedDay === day;
    const lengths = useRef<HTMLDivElement>(null);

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
        <div className={cn("flex flex-col gap-2", className)}>
            <div ref={lengths} className="flex gap-1.5">
                {TSUME_LENGTHS.map((n) => (
                    <button
                        key={n}
                        type="button"
                        aria-pressed={n === length}
                        aria-label={lengthLabel(n, markOf(n))}
                        onClick={() => onLengthChange(n)}
                        className={cn(
                            "flex h-9 flex-1 items-center justify-center gap-1 rounded-md border text-sm max-[359px]:text-xs text-wafuu-sumi transition-colors",
                            n === length
                                ? "border-wafuu-sumi bg-wafuu-washi-warm font-semibold"
                                : "border-border hover:bg-wafuu-washi-warm",
                        )}
                    >
                        {t("tsume.length", { count: n })}
                        <PawMark mark={markOf(n)} />
                    </button>
                ))}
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
                    onLeave={() => lengths.current?.querySelector("button")?.focus()}
                    next={(solvedByUser) => {
                        const variant = solvedByUser ? "default" : "ghost";
                        return nextLength ? (
                            <Button
                                size="sm"
                                variant={variant}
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
                <div>
                    <div aria-hidden inert>
                        <ShogiBoard readOnly grid={EMPTY_GRID} reserveBoardLabelSpace={false} />
                    </div>
                    <div className="flex h-[calc(var(--shogi-cell-size,48px)*0.9+16px)] items-center justify-end gap-2 pt-2 text-sm">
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
                    <div className="h-9" />
                </div>
            )}
        </div>
    );
}
