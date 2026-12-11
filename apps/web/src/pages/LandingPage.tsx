import { t } from "@shogi/i18n";
import { Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { AuthBadge } from "../components/AuthBadge";
import { HeaderNav } from "../components/HeaderNav";
import { HeroBoard } from "../components/HeroBoard";
import { PageHeader } from "../components/PageHeader";
import { HOME_FEATURES, HOME_RECORDS, type HomeEntry } from "../seo/route-meta";

export default function LandingPage(): ReactElement {
    return (
        <>
            <PageHeader items={[{ label: t("seo.siteName") }]} right={<HeaderNav />} />
            <main className="mx-auto grid w-full max-w-[1100px] items-center gap-12 px-4 py-8 sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:py-16">
                <div className="min-w-0">
                    <h1 className="sr-only">{t("seo.siteName")}</h1>
                    <nav
                        aria-label={t("home.mainFeatures")}
                        className="grid auto-rows-fr grid-cols-2 gap-2.5 sm:gap-3"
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
                                        className="group flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-wafuu-washi-warm/60 p-3 max-[359px]:px-2.5 text-left transition-colors hover:border-wafuu-shu hover:bg-wafuu-washi-warm sm:p-5"
                                    >
                                        <span className="flex items-baseline justify-between gap-2 font-display text-lg font-semibold leading-snug text-wafuu-sumi max-[359px]:text-base sm:text-xl">
                                            {label}
                                            <span
                                                aria-hidden="true"
                                                className="hidden shrink-0 font-sans text-sm text-wafuu-shu transition-transform motion-safe:group-hover:translate-x-0.5 sm:inline"
                                            >
                                                →
                                            </span>
                                        </span>
                                        <span
                                            id={`home-${path.slice(1)}`}
                                            className="text-pretty text-sm leading-relaxed text-wafuu-sumi-light sm:text-sm"
                                        >
                                            {description}
                                        </span>
                                        {/* 狭い幅では題の横に矢印を置くと題が折れるので、入口だと分かる印を右下に置く。 */}
                                        <span
                                            aria-hidden="true"
                                            className="mt-auto self-end text-sm leading-none text-wafuu-shu sm:hidden"
                                        >
                                            →
                                        </span>
                                    </Link>
                                );
                            },
                        )}
                    </nav>

                    <nav
                        aria-labelledby="home-records"
                        className="mt-7 border-t border-border pt-4 sm:mt-9"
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
                                                requiresAuth
                                                    ? `${authId} ${describedId}`
                                                    : describedId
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
                </div>
                <HeroBoard className="hidden lg:flex" />
            </main>
        </>
    );
}
