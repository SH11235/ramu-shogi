import { formatDateTime, t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { getRouteApi } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { parseTsumeDateKey, tsumeDate, tsumeDateKey } from "../../tsume/dailyTsume";
import { TsumeCalendar } from "../../tsume/TsumeCalendar";
import { TsumePractice } from "../../tsume/TsumePractice";
import type { TsumeLength } from "../../tsume/tsumeLengths";
import { useTsumeProgress } from "../../tsume/useTsumeProgress";
import { useTsumeToday } from "../../tsume/useTsumeToday";

const route = getRouteApi("/tsume");

const dayLabel = (day: number): string =>
    formatDateTime(tsumeDate(day), { month: "long", day: "numeric", weekday: "short" });

export default function TsumePage(): ReactElement {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const today = useTsumeToday();
    const { markOf, firstUnsolved, mark, totals } = useTsumeProgress();
    const day = parseTsumeDateKey(search.date, today);
    const [initialLength] = useState(() => firstUnsolved(day));
    const length = search.moves ?? initialLength;

    const open = (nextDay: number, moves: TsumeLength) =>
        navigate({
            search: { date: nextDay === today ? undefined : tsumeDateKey(nextDay), moves },
            replace: true,
            resetScroll: false,
        });

    return (
        <>
            <PageHeader
                items={[{ label: t("seo.siteName"), to: "/" }, { label: t("seo.tsume.label") }]}
                right={<HeaderNav />}
            />
            <PageContainer width="wide" className="py-4 sm:pt-10">
                <div className="flex flex-col gap-5 sm:gap-8 lg:flex-row lg:items-baseline lg:justify-center lg:gap-14">
                    <div className="mx-auto flex w-fit flex-col gap-3 [--shogi-cell-size:min(calc((100vw-35px)/9),max(calc((100dvh-240px)/10),40px),64px)] max-sm:[--shogi-cell-size:calc((100vw-35px)/9)] lg:mx-0">
                        <PageHeading title={dayLabel(day)} />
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
                                        onClick={() => open(day - 1, firstUnsolved(day - 1))}
                                    >
                                        {t("tsume.previousDay")}
                                    </Button>
                                )
                            }
                        />
                    </div>
                    <div className="min-w-0 flex-1 lg:max-w-md">
                        <TsumeCalendar
                            today={today}
                            selected={day}
                            markOf={markOf}
                            totals={totals}
                            onSelect={(d) => open(d, firstUnsolved(d))}
                        />
                    </div>
                </div>
            </PageContainer>
        </>
    );
}
