import { t } from "@shogi/i18n";
import { Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { AuthBadge } from "../components/AuthBadge";
import { HeaderNav } from "../components/HeaderNav";
import { PageHeader } from "../components/PageHeader";
import { HOME_FEATURES, HOME_RECORDS, type HomeEntry } from "../seo/route-meta";
import { TodayTsume } from "../tsume/TodayTsume";

export default function LandingPage(): ReactElement {
    return (
        <>
            <PageHeader items={[{ label: t("seo.siteName") }]} right={<HeaderNav />} />
            <main className="mx-auto grid w-full max-w-[1100px] items-start gap-5 px-4 py-4 sm:gap-8 sm:px-8 sm:pt-10 lg:grid-cols-[auto_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-14">
                <h1 className="sr-only">{t("seo.siteName")}</h1>
                <TodayTsume className="mx-auto max-sm:-mb-3 lg:row-span-2" />

                <nav
                    aria-label={t("home.mainFeatures")}
                    className="grid min-w-0 grid-cols-2 gap-2.5 lg:grid-cols-1 lg:gap-0 lg:border-t lg:border-border"
                >
                    {HOME_FEATURES.map(
                        ({ path, label: labelId, description: descriptionId, usageAction }) => {
                            const label = t(labelId);
                            const description = t(descriptionId);
                            return (
                                <Link
                                    key={path}
                                    data-usage-action={usageAction}
                                    to={path}
                                    aria-label={label}
                                    aria-describedby={`home-${path.slice(1)}`}
                                    className="flex min-h-12 min-w-0 flex-col justify-center gap-1 rounded-md border border-border bg-wafuu-washi-warm/60 px-3 py-2 transition-colors hover:bg-wafuu-washi-warm lg:min-h-24 lg:rounded-none lg:border-0 lg:border-b lg:bg-transparent"
                                >
                                    <span className="font-display text-base font-semibold leading-snug text-wafuu-sumi lg:text-xl">
                                        {label}
                                    </span>
                                    <span
                                        id={`home-${path.slice(1)}`}
                                        className="sr-only text-pretty text-sm leading-relaxed text-wafuu-sumi-light lg:not-sr-only"
                                    >
                                        {description}
                                    </span>
                                </Link>
                            );
                        },
                    )}
                </nav>

                <nav
                    aria-labelledby="home-records"
                    className="min-w-0 max-lg:border-t max-lg:border-border max-lg:pt-4 lg:px-3"
                >
                    <h2
                        id="home-records"
                        className="font-display text-base font-semibold text-wafuu-sumi sm:text-lg"
                    >
                        {t("home.viewRecords")}
                    </h2>
                    <div className="mt-1 grid grid-cols-2 gap-3">
                        {HOME_RECORDS.map(
                            ({
                                path,
                                label: labelId,
                                description: descriptionId,
                                usageAction,
                                requiresAuth,
                            }: HomeEntry) => {
                                const label = t(labelId);
                                const description = t(descriptionId);
                                const describedId = `home-${path.slice(1)}`;
                                const authId = `${describedId}-auth`;
                                return (
                                    <Link
                                        key={path}
                                        data-usage-action={usageAction}
                                        to={path}
                                        aria-label={label}
                                        // aria-label が子の文字を上書きするので、印は説明として読ませる。
                                        aria-describedby={
                                            requiresAuth ? `${authId} ${describedId}` : describedId
                                        }
                                        className="group flex min-h-11 flex-col items-start gap-1 rounded py-2"
                                    >
                                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                            <span className="font-semibold text-wafuu-ai underline decoration-wafuu-ai/40 underline-offset-4 group-hover:decoration-current">
                                                {label}
                                            </span>
                                            {requiresAuth && (
                                                <span id={authId} className="flex">
                                                    <AuthBadge />
                                                </span>
                                            )}
                                        </span>
                                        <span
                                            id={`home-${path.slice(1)}`}
                                            className="text-pretty text-xs leading-relaxed text-wafuu-sumi-light sm:text-sm"
                                        >
                                            {description}
                                        </span>
                                    </Link>
                                );
                            },
                        )}
                    </div>
                </nav>
            </main>
        </>
    );
}
