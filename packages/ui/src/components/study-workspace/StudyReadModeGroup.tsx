import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { type ReactElement, useId, useRef } from "react";
import { StudyModeReason } from "./StudyModeReason";

/**
 * 研究ノートの読み方。エンジンは一度に 1 つしか読めないので、どれか 1 つを選ぶ。
 * - `read`: 開いている局面を読み続ける（局面を移れば、移った先を）。
 * - `pass`: いまの局面にパスを変化として足し、パスした局面を読み続ける。
 * - `mate`: 開いている局面の詰みを探す（局面を移れば、移った先を）。
 * - `stop`: 読まない。
 */
export type StudyReadMode = "read" | "pass" | "mate" | "stop";

export type StudyReadKind = "read" | "mate";

const OPTIONS: readonly {
    mode: StudyReadKind;
    label: SimpleMessageId;
    title: SimpleMessageId;
    usageAction: string;
}[] = [
    {
        mode: "read",
        label: "study.readMode.readButton",
        title: "study.readMode.readDescription",
        usageAction: "study.read_mode.read",
    },
    {
        mode: "mate",
        label: "study.readMode.mateButton",
        title: "study.readMode.mateDescription",
        usageAction: "study.read_mode.mate",
    },
];

/** 選んでいる読み方の、グループの下に出す説明。 */
const STOP_ACTION = { usageAction: "study.read_mode.stop" };

export const STUDY_READ_MODE_STATUS: Record<StudyReadMode, SimpleMessageId> = {
    read: "study.readMode.readDescription",
    pass: "study.readMode.passStatus",
    mate: "study.readMode.mateStatus",
    stop: "study.readMode.stopStatus",
};

export function StudyReadModeGroup({
    mode,
    enabled,
    onChange,
    onToggle,
    onPass,
    passActive,
    disabled = {},
    modeLocked = false,
    mateUnavailableReason,
    describedBy,
    compact = false,
}: {
    mode: StudyReadKind;
    enabled: boolean;
    onChange: (mode: StudyReadKind) => void;
    onToggle: () => void;
    onPass?: () => void;
    passActive?: boolean;
    disabled?: Partial<Record<StudyReadMode, boolean>>;
    modeLocked?: boolean;
    mateUnavailableReason?: "unsupported" | "preparing" | null;
    describedBy?: string;
    compact?: boolean;
}): ReactElement {
    const buttonClass =
        "min-h-11 whitespace-nowrap px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50";
    const switchLabel = t("study.readMode.followLabel");
    const reasonId = useId();
    const readButton = useRef<HTMLButtonElement>(null);
    const mateButton = useRef<HTMLButtonElement>(null);
    const reason = modeLocked
        ? t("study.readMode.modeLockedFull")
        : disabled.mate && mateUnavailableReason === "preparing"
          ? t("study.readMode.mateUnavailablePreparing")
          : disabled.mate && mateUnavailableReason === "unsupported"
            ? t("study.readMode.mateUnavailableUnsupported")
            : null;
    return (
        <div
            className={cn(
                "items-center",
                compact ? "flex gap-1" : "grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2",
            )}
        >
            <div className="flex min-w-0 items-center gap-1">
                <fieldset
                    data-study-read-mode=""
                    aria-describedby={
                        modeLocked
                            ? reasonId
                            : reason
                              ? [describedBy, reasonId].filter(Boolean).join(" ")
                              : describedBy
                    }
                    className="relative m-0 flex h-11 min-w-0 flex-1 overflow-hidden rounded-md border border-border bg-wafuu-washi p-0"
                >
                    <legend className="sr-only">{t("study.readMode.legend")}</legend>
                    {OPTIONS.map((option) => (
                        <button
                            type="button"
                            key={option.mode}
                            ref={option.mode === "read" ? readButton : mateButton}
                            data-study-read-option={option.mode}
                            data-usage-action={
                                enabled && !modeLocked && mode !== option.mode
                                    ? option.usageAction
                                    : undefined
                            }
                            title={
                                modeLocked || (option.mode === "mate" && reason)
                                    ? undefined
                                    : t(option.title)
                            }
                            aria-pressed={mode === option.mode}
                            aria-describedby={
                                reason && (modeLocked || option.mode === "mate")
                                    ? reasonId
                                    : undefined
                            }
                            disabled={modeLocked || disabled[option.mode]}
                            onClick={() => onChange(option.mode)}
                            className={cn(
                                buttonClass,
                                "relative inline-flex min-h-0 min-w-11 items-center justify-center hover:bg-secondary",
                                // スマホでは英語の Search も文字幅を確保し、2 択に均等割りしない。
                                compact
                                    ? "w-max flex-none px-1 max-[360px]:px-0.5 max-[360px]:text-xs"
                                    : "flex-1 px-1.5",
                                mode === option.mode
                                    ? "bg-secondary font-semibold text-foreground after:absolute after:inset-x-2 after:bottom-1 after:h-0.5 after:rounded-full after:bg-current"
                                    : "text-muted-foreground",
                            )}
                        >
                            {t(option.label)}
                        </button>
                    ))}
                    {reason && (
                        <>
                            <span className="sr-only" id={reasonId}>
                                {reason}
                            </span>
                            <StudyModeReason
                                key={modeLocked ? "full" : mateUnavailableReason}
                                label={t(
                                    modeLocked
                                        ? "study.readMode.modeLockedReasonLabel"
                                        : "study.readMode.mateUnavailableReasonLabel",
                                )}
                                reason={reason}
                                groupLock={modeLocked}
                                compact={compact}
                                restoreTo={modeLocked && mode === "read" ? readButton : mateButton}
                                className={
                                    modeLocked
                                        ? "inset-x-0"
                                        : compact
                                          ? "end-0 w-11"
                                          : "end-0 w-1/2"
                                }
                            />
                        </>
                    )}
                </fieldset>
                {onPass && (
                    <button
                        type="button"
                        data-usage-action="study.read_mode.pass"
                        title={t("study.readMode.passDescription")}
                        disabled={disabled.pass}
                        data-active={passActive || undefined}
                        onClick={() => {
                            if (!disabled.pass && !passActive) onPass();
                        }}
                        className={cn(buttonClass, "rounded-md border border-border")}
                    >
                        {t("study.readMode.passButton")}
                    </button>
                )}
            </div>
            <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-describedby={describedBy}
                data-usage-action={
                    enabled
                        ? STOP_ACTION.usageAction
                        : OPTIONS.find((option) => option.mode === mode)?.usageAction
                }
                disabled={!enabled && disabled[mode]}
                onClick={onToggle}
                className={cn(
                    buttonClass,
                    "flex min-w-0 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border border-border bg-card px-0.5 hover:bg-secondary",
                    compact && "min-w-12",
                )}
            >
                <span className="text-[10px] leading-3 text-muted-foreground">{switchLabel}</span>
                <span
                    aria-hidden="true"
                    data-study-switch-track=""
                    className={cn(
                        "flex h-5 w-10 items-center rounded-full border px-0.5",
                        enabled
                            ? "justify-end border-foreground bg-foreground"
                            : "justify-start border-muted-foreground bg-muted",
                    )}
                >
                    <span
                        className={cn(
                            "size-3.5 shrink-0 rounded-full",
                            enabled ? "bg-card" : "bg-muted-foreground",
                        )}
                    />
                </span>
            </button>
        </div>
    );
}
