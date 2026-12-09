/**
 * 時間の決まり（秒読み・加算・切れ負け・1手○秒）の説明。時間の選択肢の見出しの横に「?」で置く。
 * 押して開く（スマホではホバーで出る説明が使えない）。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover";

const RULES = [
    {
        name: "match.timeRulesHelp.byoyomiLabel",
        example: "match.timeRulesHelp.byoyomiExample",
        text: "match.timeRulesHelp.byoyomiDescription",
    },
    {
        name: "match.timeRulesHelp.incrementLabel",
        example: "match.timeRulesHelp.incrementExample",
        text: "match.timeRulesHelp.incrementDescription",
    },
    {
        name: "match.timeRulesHelp.suddenDeathLabel",
        example: "match.timeRulesHelp.suddenDeathExample",
        text: "match.timeRulesHelp.suddenDeathDescription",
    },
    {
        name: "match.timeRulesHelp.perMoveLabel",
        example: "match.timeRulesHelp.perMoveExample",
        text: "match.timeRulesHelp.perMoveDescription",
    },
] as const;

interface PlayTimeRulesHelpProps {
    /** "icon" は見出しの横の小さな「?」、"text" は「? 時間の決まり」と書いたボタン */
    variant?: "icon" | "text";
    className?: string;
}

export function PlayTimeRulesHelp({
    variant = "icon",
    className,
}: PlayTimeRulesHelpProps): ReactElement {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={t("match.timeRulesHelp.openButton")}
                    className={cn(
                        "relative inline-flex shrink-0 items-center justify-center rounded-full border border-wafuu-sumi-light bg-background font-semibold text-wafuu-sumi-light transition-colors hover:bg-wafuu-washi-warm hover:text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        // 見た目は小さく、押せる範囲は指の大きさに広げる。
                        "after:absolute after:-inset-3 after:content-['']",
                        variant === "icon" ? "h-5 w-5 text-xs" : "h-7 gap-1 px-2.5 text-xs",
                        className,
                    )}
                >
                    ?
                    {variant === "text" && (
                        <span className="font-medium">{t("match.timeRulesHelp.heading")}</span>
                    )}
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                collisionPadding={12}
                className="flex w-[min(340px,calc(100vw-24px))] flex-col gap-2.5 text-sm leading-relaxed text-wafuu-sumi"
            >
                <p className="font-semibold">{t("match.timeRulesHelp.heading")}</p>
                <dl className="flex flex-col gap-2">
                    {RULES.map((rule) => (
                        <div key={rule.name}>
                            <dt>
                                <span className="font-semibold">{t(rule.name)}</span>
                                <span className="ml-2 text-xs text-wafuu-sumi-light">
                                    {t("match.timeRulesHelp.exampleLabel", {
                                        example: t(rule.example),
                                    })}
                                </span>
                            </dt>
                            <dd className="text-xs">{t(rule.text)}</dd>
                        </div>
                    ))}
                </dl>
            </PopoverContent>
        </Popover>
    );
}
