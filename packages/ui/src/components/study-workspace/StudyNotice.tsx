import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import type { Message } from "../shogi-match/types";

/**
 * 通知。レイアウトを動かさないよう、固定した位置に重ねて出す。
 *
 * PC は表題の文字の上に左へ寄せ、右に並ぶ「新しいノート」「共有」などを隠さない。スマートフォンは
 * 画面の上端に表示の切り替えと盤があるので、画面の下（中で送れる欄の上）に出す。
 */
export function StudyNotice({
    message,
    isMobile,
    onDismiss,
}: {
    message: Message | null;
    isMobile: boolean;
    onDismiss: () => void;
}): ReactElement {
    return (
        <div
            className={cn(
                "pointer-events-none fixed z-40 flex",
                isMobile
                    ? "inset-x-0 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] justify-center px-3 landscape-phone:left-auto landscape-phone:w-[min(24rem,50vw)] landscape-phone:pr-[max(0.75rem,env(safe-area-inset-right))]"
                    : "inset-x-0 top-14 mx-auto w-full max-w-[1320px] px-4 xl:max-w-[1600px]",
            )}
        >
            {message && (
                <div
                    role={message.type === "error" ? "alert" : "status"}
                    className={cn(
                        "pointer-events-auto flex items-start gap-3 whitespace-pre-line rounded-lg border px-3 py-2 text-sm shadow-panel",
                        isMobile
                            ? "max-w-[min(36rem,100%)]"
                            : "max-w-[min(36rem,50vw)] max-lg:max-w-[32vw]",
                        message.type === "error"
                            ? "border-destructive/40 bg-card text-destructive"
                            : message.type === "warning"
                              ? "border-status-warning-border bg-card text-status-warning"
                              : "border-status-success-border bg-card text-status-success",
                    )}
                >
                    <p className="min-w-0 flex-1">{message.text}</p>
                    <button
                        type="button"
                        onClick={onDismiss}
                        className="shrink-0 rounded-sm text-xs underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        {t("common.closeButton")}
                    </button>
                </div>
            )}
        </div>
    );
}
