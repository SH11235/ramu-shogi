import type { Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useId } from "react";
import { Input } from "../../input";
import { type ClockField, useClockDraft } from "../hooks/useClockDraft";
import type { ClockSettings } from "../hooks/useClockManager";

const FIELDS = ["mainSeconds", "byoyomi"] as const satisfies readonly ClockField[];

/** 先手・後手の一方の持ち時間と秒読みを、秒で打つ 2 つの欄。 */
export function SideTimeFields({
    idPrefix,
    clock,
    isAi,
    locked,
    onChange,
    labelClassName,
    inputClassName,
}: {
    idPrefix: string;
    clock: ClockSettings[Player];
    isAi: boolean;
    /** 対局中など、設定を変えられない間 */
    locked: boolean;
    onChange: (clock: ClockSettings[Player]) => void;
    labelClassName?: string;
    inputClassName?: string;
}): ReactElement {
    const hintId = useId();
    const { groupRef, hint, invalid, fieldProps } = useClockDraft({
        fields: FIELDS,
        clock,
        isAi,
        disabled: locked || (!isAi && !clock.enabled),
        onChange,
    });
    const title = locked
        ? t("match.matchSettings.lockedInGameLabel")
        : isAi || clock.enabled
          ? undefined
          : t("match.matchSettings.enableTimeLimitMessage");
    const field = (name: (typeof FIELDS)[number], id: string, label: string) => (
        <label htmlFor={id} className={labelClassName}>
            <span className="text-xs text-wafuu-sumi-light">{label}</span>
            <Input
                {...fieldProps(name)}
                id={id}
                title={title}
                aria-describedby={hintId}
                className={inputClassName}
            />
        </label>
    );
    return (
        <div ref={groupRef} className="flex flex-col gap-2">
            {field(
                "mainSeconds",
                `${idPrefix}-main`,
                t("match.matchSettings.mainTimeSecondsLabel"),
            )}
            {field("byoyomi", `${idPrefix}-byoyomi`, t("match.matchSettings.byoyomiSecondsLabel"))}
            {/* 案内が出入りしても下の欄を動かさないよう、2 行分を取っておく。 */}
            <p
                id={hintId}
                aria-live="polite"
                className={cn(
                    "min-h-8 text-xs leading-4 [word-break:auto-phrase]",
                    invalid ? "text-destructive" : "text-wafuu-sumi-light",
                )}
            >
                {hint}
            </p>
        </div>
    );
}
