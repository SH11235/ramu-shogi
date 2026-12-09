import { cn } from "@shogi/design-system";
import { getLocale, LOCALE_NAMES, LOCALES, t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@shogi/ui/components/dialog";
import type { ReactElement } from "react";
import { switchLocale } from "../platform/locale";

export function LanguageSwitcher({ confirmLeave }: { confirmLeave: boolean }): ReactElement {
    const current = getLocale();
    const heading = current === "en" ? t("nav.language") : t("nav.languageWithEnglish");
    return (
        <Dialog>
            <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                    {heading}
                </Button>
            </DialogTrigger>
            <DialogContent className="w-[min(400px,calc(100%-24px))] space-y-4">
                <DialogHeader>
                    <DialogTitle>{heading}</DialogTitle>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-1">
                    {LOCALES.map((locale) => (
                        <button
                            key={locale}
                            type="button"
                            lang={locale}
                            aria-pressed={locale === current}
                            className={cn(
                                "min-h-9 rounded-md px-3 py-1.5 text-left text-sm",
                                locale === current
                                    ? "bg-wafuu-washi-warm font-medium text-wafuu-sumi"
                                    : "text-wafuu-sumi-light hover:bg-muted/50 hover:text-wafuu-sumi",
                            )}
                            onClick={() => {
                                if (locale === current) return;
                                if (
                                    confirmLeave &&
                                    !window.confirm(t("desktop.language.confirmReload"))
                                ) {
                                    return;
                                }
                                switchLocale(locale);
                            }}
                        >
                            {LOCALE_NAMES[locale]}
                        </button>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    );
}
