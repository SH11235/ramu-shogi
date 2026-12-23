import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Link } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { TsumePractice } from "./TsumePractice";
import type { TsumeLength } from "./tsumeLengths";
import { useTsumeProgress } from "./useTsumeProgress";
import { useTsumeToday } from "./useTsumeToday";

/** トップに置く、今日の詰将棋 */
export function TodayTsume({ className }: { className?: string }): ReactElement {
    const day = useTsumeToday();
    const { markOf, firstUnsolved, mark } = useTsumeProgress();
    const [chosen, setChosen] = useState(() => ({ day, length: firstUnsolved(day) }));
    if (chosen.day !== day) setChosen({ day, length: firstUnsolved(day) });
    const setLength = (length: TsumeLength) => setChosen({ day, length });

    return (
        <section
            aria-labelledby="home-tsume"
            className={cn(
                "flex w-fit flex-col gap-2 sm:gap-3 [--shogi-cell-size:min(calc((100vw-35px)/9),max(calc((100dvh-240px)/10),40px),64px)] max-sm:[--shogi-cell-size:calc((100vw-35px)/9)]",
                className,
            )}
        >
            <div className="flex items-baseline justify-between gap-3">
                <h2 id="home-tsume" className={SECTION_TITLE_CLASS}>
                    {t("tsume.heading")}
                </h2>
                <Link
                    to="/tsume"
                    data-usage-action="home.tsume"
                    className="text-sm text-wafuu-ai underline decoration-wafuu-ai/40 underline-offset-4 hover:decoration-current"
                >
                    {t("tsume.archive")}
                </Link>
            </div>
            <TsumePractice
                day={day}
                length={chosen.length}
                onLengthChange={setLength}
                usage={{ place: "home", day: "today" }}
                markOf={(n) => markOf(day, n)}
                onMark={(n, reached) => mark(day, n, reached)}
                finished={(variant) => (
                    <Button asChild size="sm" variant={variant}>
                        <Link to="/tsume">{t("tsume.archive")}</Link>
                    </Button>
                )}
            />
        </section>
    );
}
