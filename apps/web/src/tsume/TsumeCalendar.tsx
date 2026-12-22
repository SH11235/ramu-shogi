import { cn } from "@shogi/design-system";
import { formatDateTime, t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { type ReactElement, useState } from "react";
import { TSUME_DAY_COUNT, tsumeDate, tsumeDayOf } from "./dailyTsume";
import { PawMark } from "./PawMark";
import { TSUME_LENGTHS, type TsumeLength } from "./tsumeLengths";

interface TsumeCalendarProps {
    today: number;
    selected: number;
    isSolved: (day: number, length: TsumeLength) => boolean;
    onSelect: (day: number) => void;
}

const monthOf = (day: number): Date => {
    const date = tsumeDate(day);
    return new Date(date.getFullYear(), date.getMonth(), 1);
};

/** 日付ごとに、解いた問題へ肉球の判子が押されていく暦。日を押すとその日の問題を開く */
export function TsumeCalendar({
    today,
    selected,
    isSolved,
    onSelect,
}: TsumeCalendarProps): ReactElement {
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
        <section aria-labelledby="tsume-calendar">
            <div className="flex items-center justify-between">
                <h2 id="tsume-calendar" className={SECTION_TITLE_CLASS}>
                    {formatDateTime(month, { year: "numeric", month: "long" })}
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
            <div className="mt-2 grid grid-cols-7 gap-y-1">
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
                    const solved = TSUME_LENGTHS.filter((length) => isSolved(day, length));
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
                                count: solved.length,
                            })}
                            onClick={() => onSelect(day)}
                            style={i === 0 ? { gridColumnStart: month.getDay() + 1 } : undefined}
                            className={cn(
                                "flex h-14 flex-col items-center justify-center gap-1.5 rounded-md border border-transparent text-sm tabular-nums text-wafuu-sumi enabled:hover:bg-wafuu-washi-warm disabled:text-wafuu-sumi/35",
                                day === selected &&
                                    "border-wafuu-sumi bg-wafuu-washi-warm font-semibold",
                            )}
                        >
                            {i + 1}
                            <span className="flex h-2.5 gap-0.5">
                                {solved.map((length) => (
                                    <PawMark key={length} className="h-2.5 w-3 fill-wafuu-shu" />
                                ))}
                            </span>
                        </button>
                    );
                })}
            </div>
        </section>
    );
}
