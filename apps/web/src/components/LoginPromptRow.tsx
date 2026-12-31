import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactElement } from "react";
import { buildLoginHref } from "../lib/loginReturn";

/** 端末の対局が主役の画面で、見出しの下にログインを控えめに出す 1 行。 */
export function LoginPromptRow({ nextPath }: { nextPath: string }): ReactElement {
    return (
        <div className="flex h-10 items-center justify-between gap-3">
            <p className="min-w-0 text-xs text-wafuu-sumi-light">
                {t("games.list.loginDescription")}
            </p>
            <Button
                asChild
                variant="outline"
                size="sm"
                className="shrink-0 text-wafuu-sumi max-md:h-10"
            >
                <a href={buildLoginHref(nextPath)}>{t("app.authRequired.loginButton")}</a>
            </Button>
        </div>
    );
}
