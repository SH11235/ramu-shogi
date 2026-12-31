import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Link } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { tsumeDateKey } from "./dailyTsume";
import { TsumePractice } from "./TsumePractice";
import { TSUME_FRAME_CLASS } from "./tsumeLayout";
import type { TsumeLength } from "./tsumeLengths";
import { useTsumeProgress } from "./useTsumeProgress";
import { useTsumeToday } from "./useTsumeToday";

/** トップに置く、今日の詰将棋。盤のほかに要る高さは、置く画面が `--tsume-rest` で渡す */
export function TodayTsume({ className }: { className?: string }): ReactElement {
    const day = useTsumeToday();
    const { markOf, firstUnsolved, mark } = useTsumeProgress();
    const [chosen, setChosen] = useState(() => ({ day, length: firstUnsolved(day) }));
    if (chosen.day !== day) setChosen({ day, length: firstUnsolved(day) });
    const setLength = (length: TsumeLength) => setChosen({ day, length });

    return (
        <section aria-labelledby="home-tsume" className={cn(TSUME_FRAME_CLASS, className)}>
            <TsumePractice
                day={day}
                length={chosen.length}
                onLengthChange={setLength}
                usage={{ place: "home", day: "today" }}
                markOf={(n) => markOf(day, n)}
                onMark={(n, reached) => mark(day, n, reached)}
                finished={(variant) =>
                    day > 0 && (
                        <Button asChild size="sm" variant={variant} className="max-lg:px-2">
                            <Link to="/tsume" search={{ date: tsumeDateKey(day - 1) }}>
                                {t("tsume.previousDay")}
                            </Link>
                        </Button>
                    )
                }
                heading={
                    <div className="relative flex shrink-0 flex-col justify-center lg:flex-row lg:items-baseline lg:justify-between lg:gap-3">
                        <h2
                            id="home-tsume"
                            className={cn(SECTION_TITLE_CLASS, "max-lg:text-base max-lg:leading-5")}
                        >
                            {t("tsume.heading")}
                        </h2>
                        <Link
                            to="/tsume"
                            data-usage-action="home.tsume"
                            className="text-xs text-wafuu-ai underline decoration-wafuu-ai/40 underline-offset-4 after:absolute after:inset-0 after:content-[''] hover:decoration-current lg:text-sm lg:after:hidden"
                        >
                            {t("tsume.archive")}
                        </Link>
                    </div>
                }
            />
        </section>
    );
}
