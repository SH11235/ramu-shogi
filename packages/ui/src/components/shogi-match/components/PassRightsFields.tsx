import { t } from "@shogi/i18n";
import { type ReactElement, useId, useState } from "react";
import type { PassRightsSettings } from "../types";

const MAX_PASS_RIGHTS = 10;

const SIDES = [
    {
        side: "sente",
        countKey: "senteInitialCount",
        heading: "match.matchSettings.markedSenteHeading",
        decrease: "match.passRights.decreaseSenteButton",
        increase: "match.passRights.increaseSenteButton",
        headingClassName: "text-wafuu-shu",
    },
    {
        side: "gote",
        countKey: "goteInitialCount",
        heading: "match.matchSettings.markedGoteHeading",
        decrease: "match.passRights.decreaseGoteButton",
        increase: "match.passRights.increaseGoteButton",
        headingClassName: "text-wafuu-ai",
    },
] as const;

const STEP_BUTTON_CLASS =
    "flex h-10 w-10 items-center justify-center rounded border border-border bg-card text-base text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

interface PassRightsFieldsProps {
    settings: PassRightsSettings;
    onChange: (settings: PassRightsSettings) => void;
    disabled: boolean;
}

/** パス権を使うときの入力（先後の初期パス権数と、パスの前に確認する残り時間）。 */
export function PassRightsFields({
    settings,
    onChange,
    disabled,
}: PassRightsFieldsProps): ReactElement {
    return (
        <>
            <div className="flex flex-col gap-2">
                <span className="text-sm">{t("match.matchSettings.initialPassRightsLabel")}</span>
                <div className="grid grid-cols-2 gap-3">
                    {SIDES.map(
                        ({ side, countKey, heading, decrease, increase, headingClassName }) => {
                            const count = settings[countKey];
                            const setCount = (next: number) =>
                                onChange({
                                    ...settings,
                                    [countKey]: Math.min(MAX_PASS_RIGHTS, Math.max(0, next)),
                                });
                            return (
                                <div key={side} className="flex flex-col gap-1">
                                    <div
                                        className={`text-center text-xs font-semibold ${headingClassName}`}
                                    >
                                        {t(heading)}
                                    </div>
                                    <div className="flex items-center justify-center gap-1">
                                        <button
                                            type="button"
                                            aria-label={t(decrease)}
                                            onClick={() => setCount(count - 1)}
                                            disabled={disabled || count <= 0}
                                            className={STEP_BUTTON_CLASS}
                                        >
                                            −
                                        </button>
                                        <span className="w-8 text-center text-base font-semibold tabular-nums">
                                            {count}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label={t(increase)}
                                            onClick={() => setCount(count + 1)}
                                            disabled={disabled || count >= MAX_PASS_RIGHTS}
                                            className={STEP_BUTTON_CLASS}
                                        >
                                            +
                                        </button>
                                    </div>
                                </div>
                            );
                        },
                    )}
                </div>
            </div>
            <PassConfirmationTimeField
                thresholdMs={settings.confirmDialogThresholdMs}
                onChange={(confirmDialogThresholdMs) =>
                    onChange({ ...settings, confirmDialogThresholdMs })
                }
                disabled={disabled}
            />
        </>
    );
}

/** 保存はミリ秒、入力は秒（小数 1 桁まで）。 */
function PassConfirmationTimeField({
    thresholdMs,
    onChange,
    disabled,
}: {
    thresholdMs: number;
    onChange: (thresholdMs: number) => void;
    disabled: boolean;
}): ReactElement {
    const id = useId();
    // 打っている間は、消して空になった欄を保存済みの値で埋め戻さない。
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3">
                <label htmlFor={id} className="min-w-0 text-sm">
                    {t("match.passRights.confirmationTimeLabel")}
                </label>
                <span className="flex shrink-0 items-center gap-1.5 text-sm">
                    <input
                        id={id}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step={1}
                        aria-describedby={`${id}-help`}
                        value={draft ?? String(Math.round(thresholdMs / 100) / 10)}
                        onChange={(event) => {
                            const text = event.target.value;
                            setDraft(text);
                            const seconds = Number(text);
                            if (text.trim() !== "" && Number.isFinite(seconds)) {
                                onChange(Math.max(0, Math.round(seconds * 10)) * 100);
                            }
                        }}
                        onBlur={() => setDraft(null)}
                        disabled={disabled}
                        className="h-10 w-20 rounded border border-border bg-card px-2 text-right text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    />
                    {t("match.advancedSettings.secondUnit")}
                </span>
            </div>
            <p id={`${id}-help`} className="text-xs text-wafuu-sumi-light">
                {t("match.passRights.confirmationTimeHelp")}
            </p>
        </div>
    );
}
