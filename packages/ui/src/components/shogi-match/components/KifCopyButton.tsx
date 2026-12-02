import type { ReactElement } from "react";
import { useClipboardCopy } from "../../../hooks/useClipboardCopy";
import { useUsageTracker } from "../../../providers/UsageContext";
import { Button } from "../../button";
import { CheckIcon, CopyIcon } from "../../line-icons";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../tooltip";

export function KifCopyButton({
    getKif,
    showLabel = false,
    disabled = false,
}: {
    getKif: () => string;
    showLabel?: boolean;
    disabled?: boolean;
}): ReactElement {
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
            {showLabel ? (
                <Button
                    type="button"
                    variant="outline"
                    onClick={handleCopy}
                    disabled={disabled}
                    className="w-full"
                    aria-label="KIF形式でコピー"
                >
                    <span aria-live="polite">
                        {copySuccess ? "コピーしました" : "KIF形式でコピー"}
                    </span>
                </Button>
            ) : (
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
                            disabled={disabled}
                            aria-label="KIF形式でコピー"
                        >
                            {copySuccess ? <CheckIcon /> : <CopyIcon />}
                        </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                        <div className="text-[11px]">
                            {copySuccess ? "コピー完了!" : "KIF形式でコピー"}
                        </div>
                    </TooltipContent>
                    {/* アイコンだけのボタンは名前が変わらないので、成功は別の欄で読み上げる。 */}
                    <span role="status" className="sr-only">
                        {copySuccess ? "コピーしました" : ""}
                    </span>
                </Tooltip>
            )}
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
