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
    /** `compact` は、スマホの盤の下の操作の行 (グラフ・対局情報と並ぶ) に置くボタン。 */
    size?: "default" | "compact";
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
    // 小さいボタンのエラーは盤や移動のボタンに重なるので、しばらくしたら消す（押し直せばまた出る）。
    const [compactErrorHidden, setCompactErrorHidden] = useState(false);
    useEffect(() => {
        setCompactErrorHidden(false);
        if (!compact || !error) return;
        const timer = setTimeout(() => setCompactErrorHidden(true), COMPACT_ERROR_MS);
        return () => clearTimeout(timer);
    }, [compact, error]);
    const errorAlert = error && !(compact && compactErrorHidden) && (
        <p
            role="alert"
            className={cn(
                "text-xs text-destructive",
                compact &&
                    // 行の中ほどの列に置くので、ボタンの中央を基準にし、320px の画面でも左右に出ない幅にする。
                    "pointer-events-none absolute top-full left-1/2 z-30 mt-1 w-max max-w-48 -translate-x-1/2 rounded-md border border-border bg-card px-2 py-1 shadow-popover",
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
        <div className="flex flex-col gap-1">
            <button
                type="button"
                onClick={() => void openStudy(open)}
                disabled={isBusy}
                className={cn(
                    "rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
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
