import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { MobileReviewActionButton } from "@shogi/ui/presentation/mobile-review-action";
import { StudyNoteIcon } from "@shogi/ui/presentation/shell-icons";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { useOpenStudy } from "../hooks/useOpenStudy";

interface OpenStudyButtonProps {
    /**
     * 研究ノートを開く（同じ棋譜のノートがあればそれを、無ければ作って）。開くノートの ID を返す。
     * `lib/studyEntry` の関数を渡す。
     */
    open: () => Promise<{ studyId: string }>;
    label?: string;
    /** 見た目。`primary` は主ボタン、`outline` は枠線の控えめなボタン。 */
    variant?: "primary" | "outline";
    /**
     * `compact` は、スマホの盤の下の操作の行 (グラフ・対局情報と並ぶ) に置くボタン。
     * `inline` は、PC の盤の上の行 (高さ 32px) に置くボタン。
     * `footer` は、シートの下端の操作の段 (高さ 40px) に「閉じる」と並べるボタン。
     */
    size?: "default" | "compact" | "inline" | "footer";
    className?: string;
}

const COMPACT_ERROR_MS = 6000;

/**
 * 「研究ノートで開く」。棋譜を見ている画面（rshogi viewer、自分の対局、`/play`）に置く共通の入口。
 * 押すと研究ノートを用意して、その画面へ移る。
 */
export function OpenStudyButton({
    open,
    label = t("app.openStudy.openButton"),
    variant = "primary",
    size = "default",
    className,
}: OpenStudyButtonProps): ReactElement {
    const { openStudy, isBusy, error } = useOpenStudy();

    const compact = size === "compact";
    const inFooter = size === "footer";
    const inRow = size !== "default";
    // 小さいボタンのエラーは盤や移動のボタンに重なるので、しばらくしたら消す（押し直せばまた出る）。
    const [compactErrorHidden, setCompactErrorHidden] = useState(false);
    useEffect(() => {
        setCompactErrorHidden(false);
        if (!inRow || !error) return;
        const timer = setTimeout(() => setCompactErrorHidden(true), COMPACT_ERROR_MS);
        return () => clearTimeout(timer);
    }, [inRow, error]);
    const errorAlert = error && !(inRow && compactErrorHidden) && (
        <p
            role="alert"
            className={cn(
                "text-xs text-destructive",
                inRow &&
                    // 行の中ほどの列に置くので、ボタンの中央を基準にし、320px の画面でも左右に出ない幅にする。
                    "pointer-events-none absolute left-1/2 z-30 w-max max-w-48 -translate-x-1/2 rounded-md border border-border bg-card px-2 py-1 shadow-popover",
                inRow && (inFooter ? "bottom-full mb-1" : "top-full mt-1"),
            )}
        >
            {error}
        </p>
    );
    if (compact) {
        // スマホの盤の下の操作の行に、ほかの操作と同じ形・同じ幅で並べる。エラーは行の高さを
        // 変えないよう、行の外に重ねて出す。
        return (
            <div className={cn("relative flex min-w-0 flex-1 basis-0", className)}>
                <MobileReviewActionButton
                    onClick={() => void openStudy(open)}
                    disabled={isBusy}
                    // 見える名前は短くし、読み上げでは何をするかまで伝える (見える名前を含める)。
                    aria-label={isBusy ? undefined : t("app.openStudy.openButton")}
                    tone="primary"
                    icon={<StudyNoteIcon className="h-5 w-5" />}
                    label={isBusy ? t("app.openStudy.preparingMessage") : label}
                />
                {errorAlert}
            </div>
        );
    }
    return (
        <div
            // シートの下端の段は、直接の子に左右の余白を付ける。
            className={cn(inRow ? "relative" : "flex flex-col gap-1", inFooter && "!px-0")}
        >
            <button
                type="button"
                onClick={() => void openStudy(open)}
                disabled={isBusy}
                className={cn(
                    inFooter
                        ? "h-10 w-full truncate px-2"
                        : inRow
                          ? "h-8 whitespace-nowrap px-3"
                          : "px-4 py-2",
                    "rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
                    variant === "primary"
                        ? "bg-primary text-primary-foreground shadow hover:bg-primary/90"
                        : "border border-input bg-background text-wafuu-sumi hover:bg-muted/50",
                    className,
                )}
            >
                {isBusy ? t("app.openStudy.preparingMessage") : label}
            </button>
            {errorAlert}
        </div>
    );
}
