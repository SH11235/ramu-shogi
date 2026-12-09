import {
    createTranslator,
    getLocale,
    negotiateLocale,
    readLocaleCookie,
    SOURCE_LOCALE,
} from "@shogi/i18n";
import { seoCatalog } from "@shogi/i18n/seo";
import { Button } from "@shogi/ui/components/button";
import type { ReactElement } from "react";
import { useState } from "react";
import { saveLocaleChoice, switchLocale } from "../platform/locale";

/**
 * 日本語の公開ページを、言語を選んだことのない日本語以外の人が開いたときの案内。
 * 自動では移さない (検索のクローラーは日本語の URL を日本語のまま読む)。案内の文は提案する言語で出す。
 * 閉じたら日本語を選んだものとして覚え、次から出さない。
 */
export function LocaleSuggestion(): ReactElement | null {
    const [suggested] = useState(() => {
        if (getLocale() !== SOURCE_LOCALE || readLocaleCookie(document.cookie)) return null;
        const locale = negotiateLocale(navigator.languages ?? []);
        return locale === SOURCE_LOCALE ? null : locale;
    });
    const [dismissed, setDismissed] = useState(false);
    if (!suggested || dismissed) return null;
    const tr = createTranslator(suggested, seoCatalog(suggested));
    return (
        <aside
            lang={suggested}
            aria-label={tr.t("seo.suggest.label")}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-wafuu-washi px-4 py-2 text-sm text-wafuu-sumi"
        >
            <span className="min-w-0">{tr.t("seo.suggest.message")}</span>
            <span className="flex items-center gap-2">
                <Button size="sm" onClick={() => switchLocale(suggested)}>
                    {tr.t("seo.suggest.switch")}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                        saveLocaleChoice(SOURCE_LOCALE);
                        setDismissed(true);
                    }}
                >
                    {tr.t("seo.suggest.dismiss")}
                </Button>
            </span>
        </aside>
    );
}
