import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement } from "react";

/**
 * 研究ノートの読み方。エンジンは一度に 1 つしか読めないので、どれか 1 つを選ぶ。
 * - `read`: 開いている局面を読み続ける（局面を移れば、移った先を）。
 * - `pass`: いまの局面にパスを変化として足し、パスした局面を読み続ける。
 * - `mate`: 開いている局面の詰みを探す（局面を移れば、移った先を）。
 * - `stop`: 読まない。
 */
export type StudyReadMode = "read" | "pass" | "mate" | "stop";

const OPTIONS: readonly {
    mode: StudyReadMode;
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
        mode: "pass",
        label: "study.readMode.passButton",
        title: "study.readMode.passDescription",
        usageAction: "study.read_mode.pass",
    },
    {
        mode: "mate",
        label: "study.readMode.mateButton",
        title: "study.readMode.mateDescription",
        usageAction: "study.read_mode.mate",
    },
    {
        mode: "stop",
        label: "study.readMode.stopButton",
        title: "study.readMode.stopDescription",
        usageAction: "study.read_mode.stop",
    },
];

/** 選んでいる読み方の、グループの下に出す説明。 */
export const STUDY_READ_MODE_STATUS: Record<StudyReadMode, SimpleMessageId> = {
    read: "study.readMode.readDescription",
    pass: "study.readMode.passStatus",
    mate: "study.readMode.mateStatus",
    stop: "study.readMode.stopStatus",
};

/**
 * 読み方を選ぶ枠。選んだ枠は塗りで示す。読んでいることは、局面の帯の左で走るラムで伝える
 * （枠の中に置くと名前に重ならない大きさまで縮めることになり、見えない）。
 */
export function StudyReadModeGroup({
    passEnabled,
    mode,
    onChange,
    disabled = {},
    describedBy,
    className,
}: {
    passEnabled: boolean;
    mode: StudyReadMode;
    onChange: (mode: StudyReadMode) => void;
    /** 選べない読み方（全体の解析の途中のパス、詰み探索の無いエンジンの詰み など）。 */
    disabled?: Partial<Record<StudyReadMode, boolean>>;
    /** 選んでいる読み方の状態を書いた要素の id（画面読み上げ向け）。 */
    describedBy?: string;
    className?: string;
}): ReactElement {
    // 矢印キーで選び直すラジオボタンにはしない（「パス」は棋譜に変化を足すので、通り過ぎるだけで
    // 足してしまう）。押すと選ぶボタンを並べ、選んでいる枠は aria-pressed で伝える。
    return (
        <fieldset
            data-study-read-mode=""
            aria-describedby={describedBy}
            className={cn(
                "m-0 grid min-w-0 overflow-hidden rounded-lg border border-border bg-wafuu-washi p-0",
                passEnabled ? "grid-cols-4" : "grid-cols-3",
                className,
            )}
        >
            <legend className="sr-only">{t("study.readMode.legend")}</legend>
            {OPTIONS.map((option, index) => {
                if (option.mode === "pass" && !passEnabled) return null;
                const selected = option.mode === mode;
                return (
                    <button
                        key={option.mode}
                        data-usage-action={option.usageAction}
                        type="button"
                        aria-pressed={selected}
                        title={t(option.title)}
                        disabled={disabled[option.mode] === true}
                        onClick={() => {
                            if (!selected) onChange(option.mode);
                        }}
                        className={cn(
                            "flex h-10 items-center justify-center whitespace-nowrap px-2 text-sm transition-colors max-md:h-9",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            "disabled:cursor-not-allowed disabled:opacity-40",
                            index > 0 && "border-l border-border",
                            selected
                                ? option.mode === "stop"
                                    ? "bg-muted font-semibold text-wafuu-sumi ring-1 ring-inset ring-border"
                                    : "bg-wafuu-sumi font-bold text-wafuu-washi"
                                : "font-medium text-wafuu-sumi hover:bg-wafuu-washi-warm",
                        )}
                    >
                        {t(option.label)}
                    </button>
                );
            })}
        </fieldset>
    );
}
