import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useClipboardCopy } from "../../../hooks/useClipboardCopy";
import { useUsageTracker } from "../../../providers/UsageContext";
import { Button } from "../../button";
import { CheckIcon, CopyIcon } from "../../line-icons";
import { Popover, PopoverAnchor, PopoverContent } from "../../popover";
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
    const { result, copy, dismiss } = useClipboardCopy();
    const copySuccess = result === "copied";
    const track = useUsageTracker();

    const handleCopy = async () => {
        if (await copy(getKif())) {
            track("kifu_export", { format: "kif" });
        }
    };

    return (
        <div className={showLabel ? "contents" : "relative"}>
            {showLabel ? (
                <Button
                    type="button"
                    variant="outline"
                    onClick={handleCopy}
                    disabled={disabled}
                    className="w-full"
                    aria-label={t("match.kifCopy.copyButton")}
                >
                    <span aria-live="polite">
                        {copySuccess
                            ? t("match.kifCopy.copiedLabel")
                            : t("match.kifCopy.copyButton")}
                    </span>
                </Button>
            ) : (
                <Tooltip>
                    <TooltipTrigger asChild>
                        <button
                            type="button"
                            className={`w-7 h-7 flex items-center justify-center text-sm rounded border cursor-pointer transition-colors duration-150 ${
                                copySuccess
                                    ? "bg-status-success text-status-success-fg border-status-success"
                                    : "bg-background text-wafuu-sumi border-border hover:bg-muted"
                            }`}
                            onClick={handleCopy}
                            disabled={disabled}
                            aria-label={t("match.kifCopy.copyButton")}
                        >
                            {copySuccess ? <CheckIcon /> : <CopyIcon />}
                        </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                        <div className="text-xs">
                            {copySuccess
                                ? t("match.kifCopy.copiedButton")
                                : t("match.kifCopy.copyButton")}
                        </div>
                    </TooltipContent>
                    {/* アイコンだけのボタンは名前が変わらないので、成功は別の欄で読み上げる。 */}
                    <span role="status" className="sr-only">
                        {copySuccess ? t("match.kifCopy.copiedLabel") : ""}
                    </span>
                </Tooltip>
            )}
            {showLabel ? (
                <p
                    role={result === "failed" ? "alert" : undefined}
                    aria-hidden={result !== "failed"}
                    className={cn(
                        "text-xs font-normal text-destructive",
                        result !== "failed" && "invisible",
                    )}
                >
                    {t("match.kifCopy.clipboardError")}
                </p>
            ) : (
                // 棋譜の欄は狭いので、失敗の文の場所を空けておかず、手送りに重ならないボタンの上に出す。
                <Popover open={result === "failed"} onOpenChange={dismiss}>
                    <PopoverAnchor className="absolute inset-0 -z-10" />
                    <PopoverContent
                        side="top"
                        align="end"
                        sideOffset={4}
                        className="w-56 p-2"
                        onOpenAutoFocus={(event) => event.preventDefault()}
                    >
                        <p role="alert" className="text-xs font-normal text-destructive">
                            {t("match.kifCopy.clipboardError")}
                        </p>
                    </PopoverContent>
                </Popover>
            )}
        </div>
    );
}
