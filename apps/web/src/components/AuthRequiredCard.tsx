import { cn } from "@shogi/design-system";
import { cardVariants } from "@shogi/ui/components/card";
import { Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { buildLoginHref } from "../lib/loginReturn";
import { SECTION_TITLE_CLASS } from "./PageHeading";

interface AuthRequiredCardProps {
    title: string;
    details: string[];
    nextPath: string;
    loginLabel?: string;
}

export function AuthRequiredCard({
    title,
    details,
    nextPath,
    loginLabel = "Googleでログイン",
}: AuthRequiredCardProps): ReactElement {
    const authHref = buildLoginHref(nextPath);

    return (
        <section className={cn(cardVariants({ elevation: "raised" }), "p-5")}>
            <div className="flex flex-col gap-4">
                <h2 className={SECTION_TITLE_CLASS}>{title}</h2>

                <ul className="list-disc space-y-1 pl-5 text-sm text-wafuu-sumi-light">
                    {details.map((detail) => (
                        <li key={detail}>{detail}</li>
                    ))}
                </ul>

                <div className="flex flex-col gap-2 sm:flex-row">
                    <a
                        href={authHref}
                        className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90"
                    >
                        {loginLabel}
                    </a>
                    <Link
                        to="/"
                        className="inline-flex h-10 items-center justify-center rounded-md border border-input px-4 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50"
                    >
                        トップへ戻る
                    </Link>
                </div>
            </div>
        </section>
    );
}
