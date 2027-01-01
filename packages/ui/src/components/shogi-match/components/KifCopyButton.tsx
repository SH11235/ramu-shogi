import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type ReactElement, useEffect, useState } from "react";
import { useClipboardCopy } from "../../../hooks/useClipboardCopy";
import { useUsageTracker } from "../../../providers/UsageContext";
import { Button } from "../../button";
import { CheckIcon, CopyIcon } from "../../line-icons";
import { Popover, PopoverAnchor, PopoverContent } from "../../popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../tooltip";

/** 失敗の文は下の操作に重なるので、しばらくしたら消す（押し直せばまた出る）。 */
const COPY_ERROR_MS = 6_000;

export function KifCopyButton({
    getKif,
    showLabel = false,
    disabled = false,
    errorPlacement = "below",
    className,
}: {
    getKif: () => string | Promise<string>;
    showLabel?: boolean;
    disabled?: boolean;
    /** 失敗の文を重ねる側。画面やシートの下端に置くときは "above" にする */
    errorPlacement?: "above" | "below";
    className?: string;
}): ReactElement {
    const { result, copy } = useClipboardCopy();
    const copySuccess = result === "copied";
    const [errorVisible, setErrorVisible] = useState(false);
    useEffect(() => {
        if (!errorVisible) return;
        const timer = setTimeout(() => setErrorVisible(false), COPY_ERROR_MS);
        return () => clearTimeout(timer);
    }, [errorVisible]);
    const track = useUsageTracker();

    const handleCopy = async () => {
        setErrorVisible(false);
        let kif: string;
        try {
            kif = await getKif();
        } catch (error) {
            console.error("棋譜を書き出せませんでした", error);
            setErrorVisible(true);
            return;
        }
        if (await copy(kif, () => setErrorVisible(true))) {
            track("kifu_export", { format: "kif" });
        }
    };

    return (
        <div className={cn("relative", className)}>
            {showLabel ? (
                <Button
                    type="button"
                    variant="outline"
                    onClick={handleCopy}
                    disabled={disabled}
                    className="w-full"
                    aria-label={t("match.kifCopy.copyButton")}
                >
                    {/* 文字が替わっても幅を変えず、隣の操作を動かさない。 */}
                    <span
                        aria-live="polite"
                        data-label={t("match.kifCopy.copyButton")}
                        data-copied-label={t("match.kifCopy.copiedLabel")}
                        className="grid before:invisible before:h-0 before:content-[attr(data-label)] after:invisible after:h-0 after:content-[attr(data-copied-label)]"
                    >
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
                            className={`w-7 h-7 flex items-center justify-center text-sm rounded border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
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
                errorVisible && (
                    <p
                        role="alert"
                        className={cn(
                            "pointer-events-none absolute right-0 z-10 w-max max-w-72 rounded-md border border-border bg-background px-2 py-1 text-xs font-normal text-destructive shadow-popover",
                            errorPlacement === "above" ? "bottom-full mb-1" : "top-full mt-1",
                        )}
                    >
                        {t("match.kifCopy.clipboardError")}
                    </p>
                )
            ) : (
                // 棋譜の欄は狭いので、失敗の文の場所を空けておかず、手送りに重ならないボタンの上に出す。
                <Popover open={errorVisible} onOpenChange={setErrorVisible}>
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
