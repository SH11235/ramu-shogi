import {
    createTranslator,
    getLocale,
    negotiateLocale,
    readLocaleCookie,
    SOURCE_LOCALE,
    splitLocalePrefix,
} from "@shogi/i18n";
import { seoCatalog } from "@shogi/i18n/seo";
import { Button } from "@shogi/ui/components/button";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { useLocation } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useState } from "react";
import { saveLocaleChoice, switchLocale } from "../platform/locale";
import { isLocalizedPublicPath } from "../seo/route-meta";

// 盤が主役の画面では盤を押し下げないよう出さない
const PATHS_WITHOUT_SUGGESTION = new Set(["/play"]);

/**
 * 日本語の公開ページ (訳し終えたもの) を、言語を選んだことのない日本語以外の人が開いたときの案内。
 * 自動では移さない (検索のクローラーは日本語の URL を日本語のまま読む)。案内の文は提案する言語で出す。
 * 閉じたら日本語を選んだものとして覚え、次から出さない。
 */
export function LocaleSuggestion(): ReactElement | null {
    const { pathname } = useLocation();
    const [suggested] = useState(() => {
        if (getLocale() !== SOURCE_LOCALE || readLocaleCookie(document.cookie)) return null;
        const locale = negotiateLocale(navigator.languages ?? [], SOURCE_LOCALE);
        return locale === SOURCE_LOCALE ? null : locale;
    });
    const [dismissed, setDismissed] = useState(false);
    const path = splitLocalePrefix(pathname).path;
    if (
        !suggested ||
        dismissed ||
        !isLocalizedPublicPath(path) ||
        PATHS_WITHOUT_SUGGESTION.has(path)
    ) {
        return null;
    }
    const tr = createTranslator(suggested, seoCatalog(suggested));
    return (
        <aside
            lang={suggested}
            aria-label={tr.t("seo.suggest.label")}
            className="flex items-center gap-2 border-b border-border bg-wafuu-washi py-1.5 pr-2 pl-4 text-sm text-wafuu-sumi"
        >
            <span className="min-w-0">{tr.t("seo.suggest.message")}</span>
            <Button
                size="sm"
                variant="outline"
                className="h-8 shrink-0"
                onClick={() => switchLocale(suggested)}
            >
                {tr.t("seo.suggest.switch")}
            </Button>
            <CloseIconButton
                size="sm"
                aria-label={tr.t("seo.suggest.dismiss")}
                className="ml-auto"
                onClick={() => {
                    saveLocaleChoice(SOURCE_LOCALE);
                    setDismissed(true);
                }}
            />
        </aside>
    );
}
