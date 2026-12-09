import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useRef, useState } from "react";
import { normalizeSoundVoice, type SoundVoice } from "../../../hooks/useShogiSound";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { DEFAULT_DISPLAY_SETTINGS } from "../types";
import { handleMenuKeyDown } from "../utils/menuKeyNavigation";

type SoundMode = SoundVoice | "off";

const BUTTON_BASE_CLASS =
    "flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-card text-wafuu-sumi transition-colors hover:bg-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const SIZE_CLASS = {
    md: { button: "h-8 w-8", icon: "h-5 w-5" },
    // PC の盤の上の段に置くとき。犬（ラム）はこのアプリの顔なので、枠いっぱいに近い大きさで見せる。
    lg: { button: "h-9 w-9", icon: "h-7 w-7" },
} as const;

const MODE_OPTIONS: Array<{ mode: SoundMode; label: SimpleMessageId }> = [
    { mode: "dog", label: "match.sound.dogOption" },
    { mode: "standard", label: "match.sound.standardOption" },
    { mode: "off", label: "match.sound.offOption" },
];

const ICON_PROPS = {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
} as const;

function SoundIcon({ mode, className = "h-5 w-5" }: { mode: SoundMode; className?: string }) {
    if (mode === "dog") {
        // トイプードルの顔。耳を頭の後ろに描いて重ね、毛色で塗る。輪郭は文字色のままにして、
        // 明るい背景でも暗い背景でも形が読めるようにする
        return (
            <svg
                viewBox="2.3 4.1 19.4 16.2"
                className={className}
                strokeWidth="1.3"
                aria-hidden="true"
                {...ICON_PROPS}
            >
                <path
                    d="M7.2 9.8C4.8 9.6 3.3 11.7 3.5 14.4c.2 2.4 1.5 3.9 3.1 3.6 1-.2 1.4-1 1.3-1.9Z"
                    className="fill-ram-fur-deep"
                />
                <path
                    d="M16.8 9.8c2.4-.2 3.9 1.9 3.7 4.6-.2 2.4-1.5 3.9-3.1 3.6-1-.2-1.4-1-1.3-1.9Z"
                    className="fill-ram-fur-deep"
                />
                <path
                    d="M7 10a2.6 2.6 0 0 1 2.4-3.6 2.7 2.7 0 0 1 5.2 0A2.6 2.6 0 0 1 17 10l-1.3 1.5v3a3.7 3.7 0 0 1-7.4 0v-3Z"
                    className="fill-ram-fur"
                />
                <ellipse
                    cx="12"
                    cy="15.5"
                    rx="2"
                    ry="1.5"
                    className="fill-ram-cream"
                    stroke="none"
                />
                <circle cx="10.4" cy="12.9" r=".95" className="fill-ram-ink" stroke="none" />
                <circle cx="13.6" cy="12.9" r=".95" className="fill-ram-ink" stroke="none" />
                <ellipse cx="12" cy="15" rx="1" ry=".72" className="fill-ram-ink" stroke="none" />
            </svg>
        );
    }
    return (
        <svg
            viewBox="0 0 24 24"
            className={className}
            strokeWidth="1.8"
            aria-hidden="true"
            {...ICON_PROPS}
        >
            <path d="M11 5 6 9H3v6h3l5 4Z" />
            {mode === "standard" ? (
                <>
                    <path d="M15 8a6 6 0 0 1 0 8" />
                    <path d="M18 5a10 10 0 0 1 0 14" />
                </>
            ) : (
                <>
                    <path d="m16 9 5 6" />
                    <path d="m21 9-5 6" />
                </>
            )}
        </svg>
    );
}

/**
 * 着手音の切り替え。人どうしの対局では押すたびに ON/OFF、CPU 戦では「犬・通常・OFF」を選ぶメニューを出す。
 * CPU 戦は犬が既定なので、驚いた人が 1 回で確実に止められるよう、順送りではなく選択肢を並べる。
 */
export function SoundToggle({ size = "md" }: { size?: "md" | "lg" }): ReactElement {
    const sizeClass = SIZE_CLASS[size];
    const buttonClass = cn(BUTTON_BASE_CLASS, sizeClass.button);
    const { displaySettings, onDisplaySettingsChange } = useMatchState();
    const { soundVoiceSelectable, previewSound } = useShogiMatchConfig();
    const [open, setOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);
    const enabled = displaySettings.enableSound;

    if (!soundVoiceSelectable) {
        return (
            <button
                type="button"
                aria-label={t("match.sound.heading")}
                aria-pressed={enabled}
                title={enabled ? t("match.sound.turnOffButton") : t("match.sound.turnOnButton")}
                onClick={() =>
                    onDisplaySettingsChange((previous) => ({
                        ...previous,
                        enableSound: !(
                            previous.enableSound ?? DEFAULT_DISPLAY_SETTINGS.enableSound
                        ),
                    }))
                }
                className={buttonClass}
            >
                <SoundIcon mode={enabled ? "standard" : "off"} className={sizeClass.icon} />
            </button>
        );
    }

    const voice = normalizeSoundVoice(
        displaySettings.cpuSoundVoice,
        DEFAULT_DISPLAY_SETTINGS.cpuSoundVoice,
    );
    const mode: SoundMode = enabled ? voice : "off";
    const current = MODE_OPTIONS.find((option) => option.mode === mode);

    const select = (next: SoundMode) => {
        onDisplaySettingsChange((previous) => ({
            ...previous,
            enableSound: next !== "off",
            cpuSoundVoice: next === "off" ? (previous.cpuSoundVoice ?? voice) : next,
        }));
        setOpen(false);
        // 選んだ音を試しに鳴らす（この操作で、ブラウザが音を出せる状態にもなる）
        if (next !== "off") previewSound?.(next);
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={t("match.sound.selectedSoundLabel", {
                        sound: t(current?.label ?? "match.sound.offOption"),
                    })}
                    title={t("match.sound.changeSoundButton", {
                        sound: t(current?.label ?? "match.sound.offOption"),
                    })}
                    className={cn(buttonClass, "relative data-[state=open]:bg-border")}
                >
                    <SoundIcon mode={mode} className={sizeClass.icon} />
                    {/* 犬の顔だけでは相手のアイコンと紛れるので、音の設定だと分かる小さな印を添える。 */}
                    {mode === "dog" && (
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-border bg-card text-wafuu-sumi"
                        >
                            <svg
                                viewBox="0 0 24 24"
                                className="h-2.5 w-2.5"
                                strokeWidth="2.6"
                                aria-hidden="true"
                                {...ICON_PROPS}
                            >
                                <path d="M11 5 6 9H3v6h3l5 4Z" />
                                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                            </svg>
                        </span>
                    )}
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="end"
                className="w-36 p-1"
                // 先頭ではなく今の選択から矢印キーで動けるようにする
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
                }}
            >
                {/* ラジオ入力だと矢印キーで移っただけで選ばれて閉じるので、移動と決定を分けたメニューにする */}
                <div
                    ref={menuRef}
                    role="menu"
                    aria-label={t("match.sound.selectHeading")}
                    onKeyDown={(event) =>
                        handleMenuKeyDown(event, {
                            itemSelector: '[role="menuitemradio"]',
                            onClose: () => setOpen(false),
                        })
                    }
                    className="flex flex-col gap-0.5"
                >
                    {MODE_OPTIONS.map((option) => {
                        const checked = option.mode === mode;
                        return (
                            <button
                                key={option.mode}
                                type="button"
                                role="menuitemradio"
                                tabIndex={-1}
                                aria-checked={checked}
                                onClick={() => select(option.mode)}
                                className={cn(
                                    "flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-wafuu-sumi transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    checked && "bg-wafuu-kin/20 font-medium",
                                )}
                            >
                                <SoundIcon mode={option.mode} />
                                <span className="flex-1">{t(option.label)}</span>
                                {checked && (
                                    <svg
                                        viewBox="0 0 24 24"
                                        className="h-4 w-4"
                                        strokeWidth="2"
                                        aria-hidden="true"
                                        {...ICON_PROPS}
                                    >
                                        <path d="m5 12 5 5 9-10" />
                                    </svg>
                                )}
                            </button>
                        );
                    })}
                </div>
            </PopoverContent>
        </Popover>
    );
}
