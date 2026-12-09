import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { cardVariants } from "@shogi/ui/components/card";
import { Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { buildLoginHref } from "../lib/loginReturn";
import { SECTION_TITLE_CLASS } from "./PageHeading";

interface AuthRequiredCardProps {
    title: string;
    /** ログインすると何ができるかの 1 行。 */
    detail: string;
    nextPath: string;
    loginLabel?: string;
}

export function AuthRequiredCard({
    title,
    detail,
    nextPath,
    loginLabel = t("app.authRequired.loginButton"),
}: AuthRequiredCardProps): ReactElement {
    const authHref = buildLoginHref(nextPath);

    return (
        <section className={cn(cardVariants({ elevation: "raised" }), "flex flex-col gap-4 p-5")}>
            <div>
                <h2 className={cn(SECTION_TITLE_CLASS, "mb-1")}>{title}</h2>
                <p className="text-sm text-wafuu-sumi-light">{detail}</p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
                <a
                    href={authHref}
                    className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                >
                    {loginLabel}
                </a>
                <Link
                    to="/"
                    className="inline-flex h-10 items-center justify-center rounded-md border border-input px-4 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50"
                >
                    {t("app.authRequired.homeLink")}
                </Link>
            </div>
        </section>
    );
}
