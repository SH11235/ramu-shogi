import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { HeaderNav } from "../components/HeaderNav";
import { PageHeader } from "../components/PageHeader";
import { HOME_FEATURES, HOME_RECORDS, type HomeEntry } from "../seo/route-meta";
import { TodayTsume } from "../tsume/TodayTsume";
import { TSUME_LANDSCAPE_GRID_CLASS } from "../tsume/tsumeLayout";

/** 幅 1024px 未満での行き先。6 つを同じ形にし、文字は 2 行まで折り返す */
const COMPACT_ENTRY_CLASS =
    "max-lg:relative max-lg:flex max-lg:h-10 max-lg:min-w-0 max-lg:items-center max-lg:justify-center max-lg:rounded-md max-lg:border max-lg:border-border max-lg:bg-wafuu-washi-warm/60 max-lg:px-0.5 max-lg:text-center max-lg:transition-colors max-lg:hover:bg-wafuu-washi-warm";

export default function LandingPage(): ReactElement {
    return (
        <>
            <PageHeader items={[{ label: t("seo.siteName") }]} right={<HeaderNav />} />
            <main
                className={cn(
                    "mx-auto grid w-full max-w-[1100px] items-start gap-2 px-4 py-2 sm:px-8 sm:py-4 lg:grid-cols-[auto_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-14 lg:gap-y-8 lg:pt-10 landscape-phone:px-4 landscape-phone:py-2",
                    TSUME_LANDSCAPE_GRID_CLASS,
                )}
            >
                <h1 className="sr-only">{t("seo.siteName")}</h1>
                <TodayTsume className="mx-auto [--tsume-rest:276px] sm:[--tsume-rest:292px] lg:row-span-2 lg:[--tsume-rest:268px]" />

                {/* 幅 1024px 未満では、2 つの案内の行き先 6 つを 1 つの格子に並べる */}
                <div className="@container/entries mx-auto w-full max-w-[607px] lg:contents landscape-phone:col-start-2">
                    <div className="grid min-w-0 grid-cols-3 gap-1.5 lg:contents">
                        <nav
                            aria-label={t("home.mainFeatures")}
                            className="contents min-w-0 lg:grid lg:border-t lg:border-border"
                        >
                            {HOME_FEATURES.map(
                                ({
                                    path,
                                    label: labelId,
                                    description: descriptionId,
                                    usageAction,
                                }) => {
                                    const label = t(labelId);
                                    return (
                                        <Link
                                            key={path}
                                            data-usage-action={usageAction}
                                            to={path}
                                            aria-label={label}
                                            aria-describedby={`home-${path.slice(1)}`}
                                            className={cn(
                                                COMPACT_ENTRY_CLASS,
                                                "min-w-0 transition-colors hover:bg-wafuu-washi-warm lg:flex lg:min-h-24 lg:flex-col lg:justify-center lg:gap-1 lg:border-b lg:border-border lg:px-3 lg:py-2",
                                            )}
                                        >
                                            <span className="font-display text-sm font-semibold leading-tight text-wafuu-sumi @max-[19rem]/entries:text-xs lg:text-xl lg:leading-snug">
                                                {label}
                                            </span>
                                            <span
                                                id={`home-${path.slice(1)}`}
                                                className="text-pretty text-sm leading-relaxed text-wafuu-sumi-light max-lg:sr-only"
                                            >
                                                {t(descriptionId)}
                                            </span>
                                        </Link>
                                    );
                                },
                            )}
                        </nav>

                        <nav
                            aria-labelledby="home-records"
                            className="contents min-w-0 lg:block lg:px-3"
                        >
                            <h2
                                id="home-records"
                                className="font-display text-lg font-semibold text-wafuu-sumi max-lg:sr-only"
                            >
                                {t("home.viewRecords")}
                            </h2>
                            <div className="contents lg:mt-1 lg:grid lg:grid-cols-2 lg:gap-3">
                                {HOME_RECORDS.map(
                                    ({
                                        path,
                                        label: labelId,
                                        description: descriptionId,
                                        usageAction,
                                    }: HomeEntry) => {
                                        const label = t(labelId);
                                        const describedId = `home-${path.slice(1)}`;
                                        return (
                                            <Link
                                                key={path}
                                                data-usage-action={usageAction}
                                                to={path}
                                                aria-label={label}
                                                aria-describedby={describedId}
                                                className={cn(
                                                    COMPACT_ENTRY_CLASS,
                                                    "group lg:flex lg:min-h-11 lg:flex-col lg:items-start lg:gap-1 lg:rounded lg:py-2",
                                                )}
                                            >
                                                <span className="font-semibold max-lg:font-display max-lg:text-sm max-lg:leading-tight @max-[19rem]/entries:text-xs max-lg:text-wafuu-sumi lg:text-wafuu-ai lg:underline lg:decoration-wafuu-ai/40 lg:underline-offset-4 lg:group-hover:decoration-current">
                                                    {label}
                                                </span>
                                                <span
                                                    id={describedId}
                                                    className="text-pretty text-sm leading-relaxed text-wafuu-sumi-light max-lg:sr-only"
                                                >
                                                    {t(descriptionId)}
                                                </span>
                                            </Link>
                                        );
                                    },
                                )}
                            </div>
                        </nav>
                    </div>
                </div>
            </main>
        </>
    );
}
