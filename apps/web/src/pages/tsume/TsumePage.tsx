import { cn } from "@shogi/design-system";
import { formatDateTime, t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/components/popover";
import {
    useIsLandscapePhone,
    useMediaQuery,
} from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { getRouteApi } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { parseTsumeDateKey, tsumeDate, tsumeDateKey } from "../../tsume/dailyTsume";
import { TsumeCalendar } from "../../tsume/TsumeCalendar";
import { TsumePractice } from "../../tsume/TsumePractice";
import { TSUME_FRAME_CLASS, TSUME_LANDSCAPE_GRID_CLASS } from "../../tsume/tsumeLayout";
import type { TsumeLength } from "../../tsume/tsumeLengths";
import { useTsumeProgress } from "../../tsume/useTsumeProgress";
import { useTsumeToday } from "../../tsume/useTsumeToday";

const route = getRouteApi("/tsume");

const dayLabel = (day: number, month: "long" | "short" = "long"): string =>
    formatDateTime(tsumeDate(day), { month, day: "numeric", weekday: "short" });

/**
 * 横に倒したスマートフォンでは、暦が日付のボタンの下に入らない。ボタンに重ね、画面の上端から 8px の所に出す
 * （93px は、上の帯と余白を足したボタンの下端）。
 */
const LANDSCAPE_CALENDAR_OFFSET = 8 - 93;

export default function TsumePage(): ReactElement {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const today = useTsumeToday();
    const { markOf, firstUnsolved, mark, totals } = useTsumeProgress();
    const day = parseTsumeDateKey(search.date, today);
    const [initialLength] = useState(() => firstUnsolved(day));
    const length = search.moves ?? initialLength;

    const [choosing, setChoosing] = useState(false);
    // 暦が盤の横に出る幅 (lg)。開いたまま幅を広げると、見えない暦がダイアログとして残り、答えの手順のキー操作を止める
    const calendarBeside = useMediaQuery("(min-width: 64rem)");
    if (choosing && calendarBeside) setChoosing(false);
    const isLandscapePhone = useIsLandscapePhone();
    // 上の階層と並べると、英語の画面の名前が切れる幅
    const isNarrow = useMediaQuery("(max-width: 374px)");

    const open = (nextDay: number, moves: TsumeLength) =>
        navigate({
            search: { date: nextDay === today ? undefined : tsumeDateKey(nextDay), moves },
            replace: true,
            resetScroll: false,
        });

    const calendar = {
        today,
        selected: day,
        markOf,
        totals,
        onSelect: (d: number) => open(d, firstUnsolved(d)),
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/", hideOnMobile: isNarrow },
                    { label: t("seo.tsume.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="wide" className="py-2 sm:py-4 lg:pt-10 landscape-phone:py-2">
                <div
                    className={cn(
                        "lg:flex lg:items-baseline lg:justify-center lg:gap-14",
                        TSUME_LANDSCAPE_GRID_CLASS,
                    )}
                >
                    <div
                        className={cn(
                            TSUME_FRAME_CLASS,
                            "mx-auto [--tsume-rest:192px] sm:[--tsume-rest:208px] lg:mx-0 lg:[--tsume-rest:268px]",
                        )}
                    >
                        <TsumePractice
                            day={day}
                            length={length}
                            onLengthChange={(moves) => open(day, moves)}
                            usage={{ place: "tsume", day: day === today ? "today" : "past" }}
                            markOf={(n) => markOf(day, n)}
                            onMark={(n, reached) => mark(day, n, reached)}
                            finished={(variant) =>
                                day > 0 && (
                                    <Button
                                        size="sm"
                                        variant={variant}
                                        className="max-lg:px-2"
                                        onClick={() => open(day - 1, firstUnsolved(day - 1))}
                                    >
                                        {t("tsume.previousDay")}
                                    </Button>
                                )
                            }
                            heading={
                                <>
                                    <h1 className="shrink-0 lg:hidden">
                                        <Popover open={choosing} onOpenChange={setChoosing}>
                                            <PopoverTrigger
                                                aria-label={t("tsume.chooseDayLabel", {
                                                    date: dayLabel(day),
                                                })}
                                                className="flex h-11 w-[8.5rem] items-center justify-between gap-1 whitespace-nowrap rounded-md border border-border px-2 font-display text-base font-semibold text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm max-[359px]:w-[7rem] max-[359px]:px-1.5 max-[359px]:text-sm landscape-phone:w-[7.25rem] landscape-phone:text-sm"
                                            >
                                                {dayLabel(day, "short")}
                                                <ChevronIcon
                                                    expanded={choosing}
                                                    className="opacity-100"
                                                />
                                            </PopoverTrigger>
                                            <PopoverContent
                                                align="start"
                                                sideOffset={
                                                    isLandscapePhone
                                                        ? LANDSCAPE_CALENDAR_OFFSET
                                                        : undefined
                                                }
                                                collisionPadding={8}
                                                aria-label={t("tsume.chooseDayLabel", {
                                                    date: dayLabel(day),
                                                })}
                                                className="max-h-[var(--radix-popover-content-available-height)] w-[min(100vw-16px,22rem)] overflow-y-auto p-3 landscape-phone:w-[30rem] landscape-phone:p-2"
                                            >
                                                <TsumeCalendar
                                                    compact
                                                    {...calendar}
                                                    onSelect={(d) => {
                                                        setChoosing(false);
                                                        calendar.onSelect(d);
                                                    }}
                                                />
                                            </PopoverContent>
                                        </Popover>
                                    </h1>
                                    <PageHeading className="max-lg:hidden" title={dayLabel(day)} />
                                </>
                            }
                        />
                    </div>
                    <div className="min-w-0 max-w-md flex-1 max-lg:hidden">
                        <TsumeCalendar {...calendar} />
                    </div>
                </div>
            </PageContainer>
        </>
    );
}
