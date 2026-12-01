import type { ReactElement } from "react";
import { useClipboardCopy } from "../../../hooks/useClipboardCopy";
import { useUsageTracker } from "../../../providers/UsageContext";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../tooltip";

/**
 * KIF 形式でクリップボードにコピーするボタン（アイコン）。コピーできたら 2 秒だけ ✓ にする。
 */
export function KifCopyButton({ getKif }: { getKif: () => string }): ReactElement {
    const { result, copy } = useClipboardCopy();
    const copySuccess = result === "copied";
    const track = useUsageTracker();

    const handleCopy = async () => {
        if (await copy(getKif())) {
            track("kifu_export", { format: "kif" });
        }
    };

    return (
        <>
            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        className={`w-7 h-7 flex items-center justify-center text-[14px] rounded border cursor-pointer transition-colors duration-150 ${
                            copySuccess
                                ? "bg-status-success text-status-success-fg border-status-success"
                                : "bg-background text-foreground border-border hover:bg-muted"
                        }`}
                        onClick={handleCopy}
                        aria-label="KIF形式でコピー"
                    >
                        {copySuccess ? "✓" : "📋"}
                    </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                    <div className="text-[11px]">
                        {copySuccess ? "コピー完了!" : "KIF形式でコピー"}
                    </div>
                </TooltipContent>
            </Tooltip>
            <p
                role={result === "failed" ? "alert" : undefined}
                aria-hidden={result !== "failed"}
                className={`col-span-full text-xs font-normal text-destructive ${result === "failed" ? "" : "invisible"}`}
            >
                棋譜をコピーできませんでした。ブラウザーのクリップボード設定を確認して、もう一度お試しください。
            </p>
        </>
    );
}
