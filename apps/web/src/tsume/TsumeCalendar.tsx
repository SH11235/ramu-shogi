import { cn } from "@shogi/design-system";
import { formatDateTime, t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { type ReactElement, useId, useState } from "react";
import { TSUME_DAY_COUNT, tsumeDate, tsumeDayOf } from "./dailyTsume";
import { PawMark } from "./PawMark";
import { TSUME_LENGTHS, type TsumeLength } from "./tsumeLengths";
import type { TsumeMark } from "./useTsumeProgress";

interface TsumeCalendarProps {
    today: number;
    selected: number;
    markOf: (day: number, length: TsumeLength) => TsumeMark | null;
    /** これまでに解いた問題と、手を付けてまだ解いていない問題の数 */
    totals: Readonly<Record<TsumeMark, number>>;
    onSelect: (day: number) => void;
    /** 重ねて出すときの低い形。横に倒したスマートフォンでは、月の行と集計を日の表の左に置く */
    compact?: boolean;
}

const monthOf = (day: number): Date => {
    const date = tsumeDate(day);
    return new Date(date.getFullYear(), date.getMonth(), 1);
};

/** 日付ごとに、解いた問題と挑戦中の問題へ肉球の判子が押されていく暦。日を押すとその日の問題を開く */
export function TsumeCalendar({
    today,
    selected,
    markOf,
    totals,
    onSelect,
    compact = false,
}: TsumeCalendarProps): ReactElement {
    const headingId = useId();
    const [month, setMonth] = useState(() => monthOf(selected));
    const [shownFor, setShownFor] = useState(selected);
    if (shownFor !== selected) {
        setShownFor(selected);
        setMonth(monthOf(selected));
    }
    // 用意した日数を過ぎると同じ問題に戻るので、ひと回り分だけさかのぼれる
    const oldest = Math.max(0, today - TSUME_DAY_COUNT + 1);
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const firstDay = tsumeDayOf(month);
    const move = (months: number) =>
        setMonth(new Date(month.getFullYear(), month.getMonth() + months, 1));
    const weekdays = Array.from({ length: 7 }, (_, i) =>
        // 2023-01-01 は日曜
        formatDateTime(new Date(2023, 0, 1 + i), { weekday: "short" }),
    );

    return (
        <section
            aria-labelledby={headingId}
            className={cn(
                "flex flex-col",
                compact
                    ? "[--tsume-day:clamp(32px,(100svh-288px)/6,44px)] landscape-phone:grid landscape-phone:grid-cols-[8rem_minmax(0,1fr)] landscape-phone:grid-rows-[auto_1fr] landscape-phone:gap-x-4 landscape-phone:[--tsume-day:clamp(32px,(100svh-83px)/6,40px)]"
                    : "[--tsume-day:56px] [@media(max-height:640px)]:[--tsume-day:44px]",
            )}
        >
            <div
                className={cn(
                    "flex items-center justify-between",
                    compact && "landscape-phone:flex-col landscape-phone:items-start",
                )}
            >
                <h2 id={headingId} className={SECTION_TITLE_CLASS}>
                    {/* 横に倒した低い形では、長い月の名前が折り返して月送りのボタンを動かす */}
                    {formatDateTime(month, { year: "numeric", month: compact ? "short" : "long" })}
                </h2>
                <div className="flex">
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("tsume.previousMonth")}
                        disabled={firstDay <= oldest}
                        onClick={() => move(-1)}
                    >
                        <ChevronIcon className="rotate-90 opacity-100" />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("tsume.nextMonth")}
                        disabled={firstDay + daysInMonth > today}
                        onClick={() => move(1)}
                    >
                        <ChevronIcon className="-rotate-90 opacity-100" />
                    </Button>
                </div>
            </div>
            {/* 週の数は月によって 4〜6 と変わる。いつも 6 週分の場所を取り、月を送っても下の集計を動かさない */}
            <div
                className={cn(
                    "mt-2 grid grid-cols-7 grid-rows-[auto_repeat(6,var(--tsume-day))] gap-y-1",
                    compact &&
                        "landscape-phone:col-start-2 landscape-phone:row-span-2 landscape-phone:row-start-1 landscape-phone:mt-0",
                )}
            >
                {weekdays.map((name) => (
                    <span
                        key={name}
                        className="border-b border-border pb-1 text-center text-xs text-wafuu-sumi-light"
                    >
                        {name}
                    </span>
                ))}
                {Array.from({ length: daysInMonth }, (_, i) => {
                    const day = firstDay + i;
                    const marks = TSUME_LENGTHS.map((length) => markOf(day, length));
                    return (
                        <button
                            key={day}
                            type="button"
                            disabled={day < oldest || day > today}
                            aria-current={day === selected ? "date" : undefined}
                            aria-label={t("tsume.dayLabel", {
                                date: formatDateTime(tsumeDate(day), {
                                    month: "long",
                                    day: "numeric",
                                }),
                                count: marks.filter((mark) => mark === "solved").length,
                                tried: marks.filter((mark) => mark === "tried").length,
                            })}
                            onClick={() => onSelect(day)}
                            style={i === 0 ? { gridColumnStart: month.getDay() + 1 } : undefined}
                            className={cn(
                                "flex flex-col items-center justify-center gap-1 rounded-md border border-transparent text-sm tabular-nums text-wafuu-sumi enabled:hover:bg-wafuu-washi-warm disabled:text-wafuu-sumi/35",
                                day === selected &&
                                    "border-wafuu-sumi bg-wafuu-washi-warm font-semibold",
                            )}
                        >
                            {i + 1}
                            <span className="flex h-2.5 gap-px sm:gap-0.5">
                                {TSUME_LENGTHS.map((length, index) => (
                                    <PawMark
                                        key={length}
                                        mark={marks[index]}
                                        className="h-2.5 w-2.5 sm:w-3"
                                    />
                                ))}
                            </span>
                        </button>
                    );
                })}
            </div>
            <p className="mt-3 flex flex-wrap content-start gap-x-5 gap-y-1 text-sm tabular-nums text-wafuu-sumi">
                <span className="flex items-center gap-1.5">
                    <PawMark mark="solved" />
                    {t("tsume.solvedTotal", { count: totals.solved })}
                </span>
                <span className="flex items-center gap-1.5">
                    <PawMark mark="tried" />
                    {t("tsume.triedTotal", { count: totals.tried })}
                </span>
            </p>
        </section>
    );
}
