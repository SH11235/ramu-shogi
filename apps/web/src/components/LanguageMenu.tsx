import { cn } from "@shogi/design-system";
import { getLocale, LOCALE_NAMES, LOCALES, t } from "@shogi/i18n";
import { GlobeIcon } from "@shogi/ui/presentation/shell-icons";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import type { ReactElement } from "react";
import { useState } from "react";
import { chooseLocale } from "../platform/locale";
import { HEADER_TOUCH_AREA_CLASS } from "./headerTouchArea";

/** 4 言語の一覧。それぞれの言語自身の書き方で並べ、今の言語に印を付ける。`onChoose` は選んだ直後に呼ぶ。 */
export function LanguageList({ onChoose }: { onChoose: () => void }): ReactElement {
    const current = getLocale();
    return (
        <ul className="flex flex-col">
            {LOCALES.map((locale) => (
                <li key={locale}>
                    <button
                        type="button"
                        lang={locale}
                        aria-pressed={locale === current}
                        onClick={() => {
                            onChoose();
                            chooseLocale(locale);
                        }}
                        className={cn(
                            "flex min-h-9 w-full items-center rounded-md px-3 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:focus-ring",
                            locale === current
                                ? "bg-wafuu-washi-warm font-medium text-wafuu-sumi"
                                : "text-wafuu-sumi-light hover:bg-muted/50 hover:text-wafuu-sumi",
                        )}
                    >
                        {LOCALE_NAMES[locale]}
                    </button>
                </li>
            ))}
        </ul>
    );
}

/** 言語の切り替えの名前。読めない言語で表示されていても見つけられるよう、英語の "Language" を添える。 */
export function languageLabel(): string {
    return getLocale() === "en" ? t("nav.language") : t("nav.languageWithEnglish");
}

/**
 * ヘッダーに常に出す言語の切り替え。読めない言語で表示されていても見つけられるよう、地球の印と
 * 今の言語の名前 (その言語自身の書き方) を出し、読み上げの名前には英語の "Language" も添える。
 * スマホの幅では印だけにする。
 */
export function LanguageMenu(): ReactElement {
    const current = getLocale();
    const label = languageLabel();
    const [open, setOpen] = useState(false);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                // 読み上げの名前は見えている言語の名前から始める (見えている文字で指定する音声操作に合わせる)
                aria-label={`${LOCALE_NAMES[current]} (${label})`}
                title={label}
                className={cn(
                    HEADER_TOUCH_AREA_CLASS,
                    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm text-wafuu-sumi-light transition-colors hover:bg-muted/50 hover:text-wafuu-sumi focus-visible:outline-none focus-visible:focus-ring",
                )}
            >
                <GlobeIcon />
                <span lang={current} className="hidden whitespace-nowrap md:inline">
                    {LOCALE_NAMES[current]}
                </span>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label={label} className="w-44 p-1">
                <LanguageList onChoose={() => setOpen(false)} />
            </PopoverContent>
        </Popover>
    );
}
