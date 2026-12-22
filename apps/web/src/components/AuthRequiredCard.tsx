import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { cardVariants } from "@shogi/ui/primitives/card";
import { Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { buildLoginHref } from "../lib/loginReturn";
import { SECTION_TITLE_CLASS } from "./PageHeading";

const ACTION_CLASS =
    "inline-flex h-10 items-center justify-center rounded-md px-4 text-sm font-medium transition-colors";
const SECONDARY_CLASS = "border border-input text-wafuu-sumi hover:bg-muted/50";

interface AuthRequiredCardProps {
    title: string;
    /** ログインすると何ができるかの 1 行。 */
    detail: string;
    nextPath: string;
    /** 画面にほかの主役（端末の対局など）があるとき、ログインを控えめに出す。 */
    subdued?: boolean;
}

export function AuthRequiredCard({
    title,
    detail,
    nextPath,
    subdued = false,
}: AuthRequiredCardProps): ReactElement {
    const authHref = buildLoginHref(nextPath);

    return (
        <section
            className={cn(
                cardVariants({ elevation: subdued ? "none" : "raised" }),
                "flex flex-col gap-4 p-5",
            )}
        >
            <div>
                <h2 className={cn(SECTION_TITLE_CLASS, "mb-1")}>{title}</h2>
                <p className="text-sm text-wafuu-sumi-light">{detail}</p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
                <a
                    href={authHref}
                    className={cn(
                        ACTION_CLASS,
                        subdued
                            ? SECONDARY_CLASS
                            : "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90",
                    )}
                >
                    {t("app.authRequired.loginButton")}
                </a>
                {!subdued && (
                    <Link to="/" className={cn(ACTION_CLASS, SECONDARY_CLASS)}>
                        {t("app.authRequired.homeLink")}
                    </Link>
                )}
            </div>
        </section>
    );
}
