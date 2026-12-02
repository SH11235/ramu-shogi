import { Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { HeaderNav } from "../components/HeaderNav";
import { HeroBoard } from "../components/HeroBoard";
import { PageHeader } from "../components/PageHeader";
import { HOME_FEATURES, HOME_RECORDS } from "../seo/route-meta";

export default function LandingPage(): ReactElement {
    return (
        <>
            <PageHeader items={[{ label: "ラム将棋" }]} right={<HeaderNav />} />
            <main className="mx-auto grid w-full max-w-[1100px] items-center gap-12 px-4 py-8 sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:py-16">
                <div className="min-w-0">
                    <h1 className="font-display text-3xl font-semibold leading-tight max-[359px]:text-[1.625rem] text-wafuu-sumi sm:text-4xl">
                        将棋を指す・研究する
                    </h1>
                    <nav
                        aria-label="主な機能"
                        className="mt-5 grid auto-rows-fr grid-cols-2 gap-2.5 sm:mt-7 sm:gap-3"
                    >
                        {HOME_FEATURES.map(({ path, label, description }) => (
                            <Link
                                key={path}
                                to={path}
                                aria-label={label}
                                aria-describedby={`home-${path.slice(1)}`}
                                className="group flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-background p-3 max-[359px]:px-2.5 text-left transition-colors hover:border-wafuu-shu focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:p-5"
                            >
                                <span className="flex items-center justify-between gap-1 text-base font-semibold leading-snug max-[359px]:text-[15px] text-wafuu-sumi sm:text-lg">
                                    {label}
                                    <span
                                        aria-hidden="true"
                                        className="shrink-0 text-sm text-wafuu-shu max-[359px]:hidden"
                                    >
                                        →
                                    </span>
                                </span>
                                <span
                                    id={`home-${path.slice(1)}`}
                                    className="text-pretty text-[13px] leading-relaxed text-wafuu-sumi-light sm:text-sm"
                                >
                                    {description}
                                </span>
                            </Link>
                        ))}
                    </nav>

                    <nav
                        aria-labelledby="home-records"
                        className="mt-7 border-t border-border pt-4 sm:mt-9"
                    >
                        <h2
                            id="home-records"
                            className="font-display text-lg font-semibold text-wafuu-sumi"
                        >
                            棋譜を見る
                        </h2>
                        <div className="mt-1 grid grid-cols-2 gap-3">
                            {HOME_RECORDS.map(({ path, label, description }) => (
                                <Link
                                    key={path}
                                    to={path}
                                    aria-label={label}
                                    aria-describedby={`home-${path.slice(1)}`}
                                    className="group flex min-h-11 flex-col items-start gap-1 rounded py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                >
                                    <span className="font-semibold text-wafuu-ai underline decoration-wafuu-ai/40 underline-offset-4 group-hover:decoration-current">
                                        {label}
                                    </span>
                                    <span
                                        id={`home-${path.slice(1)}`}
                                        className="text-pretty text-xs leading-relaxed text-wafuu-sumi-light sm:text-sm"
                                    >
                                        {description}
                                    </span>
                                </Link>
                            ))}
                        </div>
                    </nav>
                </div>
                <HeroBoard className="hidden lg:flex" />
            </main>
        </>
    );
}
