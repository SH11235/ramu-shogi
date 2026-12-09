import { cn } from "@shogi/design-system";
import { getLocale, LOCALE_NAMES, LOCALES, t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { switchLocale } from "../platform/locale";

/**
 * 表示言語の切り替え。言語の名前はその言語自身の書き方で出し、見出しには英語の "Language" も添える
 * (読めない言語で表示されていても見つけられるように)。
 */
export function LanguageSwitcher({ className }: { className?: string }): ReactElement {
    const current = getLocale();
    return (
        <section
            className={cn("flex flex-col gap-1.5", className)}
            aria-labelledby="language-heading"
        >
            <h2 id="language-heading" className="px-3 text-xs font-medium text-wafuu-sumi-light">
                {current === "en" ? t("nav.language") : t("nav.languageWithEnglish")}
            </h2>
            <div className="grid grid-cols-2 gap-1">
                {LOCALES.map((locale) => (
                    <button
                        key={locale}
                        type="button"
                        lang={locale}
                        aria-pressed={locale === current}
                        onClick={() => {
                            if (locale !== current) switchLocale(locale);
                        }}
                        className={cn(
                            "min-h-9 rounded-md px-3 py-1.5 text-left text-sm transition-colors",
                            locale === current
                                ? "bg-wafuu-washi-warm font-medium text-wafuu-sumi"
                                : "text-wafuu-sumi-light hover:bg-muted/50 hover:text-wafuu-sumi",
                        )}
                    >
                        {LOCALE_NAMES[locale]}
                    </button>
                ))}
            </div>
        </section>
    );
}
