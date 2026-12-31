import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type ReactElement, useId } from "react";
import { Switch } from "../../switch";
import type { PassRightsSettings } from "../types";

const MAX_PASS_RIGHTS = 10;

const SIDES = [
    {
        side: "sente",
        countKey: "senteInitialCount",
        label: "match.advancedSettings.markedSenteLabel",
        decrease: "match.passRights.decreaseSenteButton",
        increase: "match.passRights.increaseSenteButton",
        labelClassName: "text-wafuu-shu",
    },
    {
        side: "gote",
        countKey: "goteInitialCount",
        label: "match.advancedSettings.markedGoteLabel",
        decrease: "match.passRights.decreaseGoteButton",
        increase: "match.passRights.increaseGoteButton",
        labelClassName: "text-wafuu-ai",
    },
] as const;

const STEP_BUTTON_CLASS =
    "flex w-10 items-center justify-center text-base hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 max-[359px]:w-9";

interface PassRightsFieldsProps {
    settings: PassRightsSettings;
    onChange: (settings: PassRightsSettings) => void;
    /** 対局中など、変更を受け付けないとき */
    disabled: boolean;
    className?: string;
}

/**
 * パス権の設定（使うかどうかと、先後それぞれの回数）。使わないときも回数の欄は押せない形で残し、
 * 切り替えで下の行を動かさない。
 */
export function PassRightsFields({
    settings,
    onChange,
    disabled,
    className,
}: PassRightsFieldsProps): ReactElement {
    const id = useId();
    const helpId = `${id}-help`;
    const countsDisabled = disabled || !settings.enabled;
    return (
        <div className={cn("flex min-w-0 flex-col text-sm text-wafuu-sumi", className)}>
            {/* 横に並べた隣の設定と紛れないよう、名前のすぐ右に置く。押せる範囲は行の高さまで広げる。 */}
            <label
                htmlFor={id}
                className={cn(
                    "flex min-h-10 w-fit items-center gap-3 font-medium",
                    disabled ? "opacity-50" : "cursor-pointer",
                )}
            >
                {t("match.passRights.fieldLabel")}
                <Switch
                    data-usage-action="play.pass_rights"
                    id={id}
                    aria-describedby={helpId}
                    checked={settings.enabled}
                    onCheckedChange={(enabled) => onChange({ ...settings, enabled })}
                    disabled={disabled}
                    className="disabled:opacity-100"
                />
            </label>
            <div className="grid grid-cols-2 gap-x-3 max-[359px]:gap-x-2">
                {SIDES.map(({ side, countKey, label, decrease, increase, labelClassName }) => {
                    const count = settings[countKey];
                    const setCount = (next: number) =>
                        onChange({
                            ...settings,
                            [countKey]: Math.min(MAX_PASS_RIGHTS, Math.max(0, next)),
                        });
                    return (
                        <div
                            key={side}
                            className="flex items-center gap-2 whitespace-nowrap max-[359px]:justify-between max-[359px]:gap-1"
                        >
                            <span className={cn(labelClassName, countsDisabled && "opacity-50")}>
                                {t(label)}
                            </span>
                            <div className="flex h-10 items-stretch overflow-hidden rounded-md border border-border bg-background">
                                <button
                                    type="button"
                                    aria-label={t(decrease)}
                                    onClick={() => setCount(count - 1)}
                                    disabled={countsDisabled || count <= 0}
                                    className={STEP_BUTTON_CLASS}
                                >
                                    −
                                </button>
                                <span
                                    aria-live="polite"
                                    className={cn(
                                        "flex w-6 items-center justify-center tabular-nums max-[359px]:w-5",
                                        countsDisabled && "opacity-50",
                                    )}
                                >
                                    {count}
                                </span>
                                <button
                                    type="button"
                                    aria-label={t(increase)}
                                    onClick={() => setCount(count + 1)}
                                    disabled={countsDisabled || count >= MAX_PASS_RIGHTS}
                                    className={STEP_BUTTON_CLASS}
                                >
                                    ＋
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>
            <p id={helpId} className="break-keep pt-1 text-xs text-wafuu-sumi-light">
                {t("match.passRights.fieldHelp")}
            </p>
        </div>
    );
}
