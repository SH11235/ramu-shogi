import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import type { ReactNode } from "react";
import { useBookViewer } from "./context";
import { usePanelFocus } from "./usePanelFocus";

interface PanelProps {
    title: ReactNode;
    /** 見出しの行の右。 */
    actions?: ReactNode;
    onClose?: () => void;
    /** 見出しの下で固定する行。 */
    fixed?: ReactNode;
    /** 下端に固定する行。 */
    footer?: ReactNode;
    /** false なら中身が自分で送る。 */
    scroll?: boolean;
    /** false なら、開いてもフォーカスを移さない。手送りしながら見る欄で使う。 */
    takesFocus?: boolean;
    className?: string;
    children?: ReactNode;
}

/** 欄の外枠。見出し 44px と、縦に送れる中身。置かれた所いっぱいの高さになる。 */
export function Panel({
    title,
    actions,
    onClose,
    fixed,
    footer,
    scroll = true,
    takesFocus = true,
    className,
    children,
}: PanelProps) {
    const { layout } = useBookViewer();
    const heading = usePanelFocus(takesFocus);
    return (
        <section className={cn("flex h-full min-w-0 flex-col text-sm", className)}>
            <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-2 md:px-0">
                <h2
                    ref={heading}
                    tabIndex={-1}
                    className={cn(SECTION_TITLE_CLASS, "min-w-0 flex-1 truncate outline-none")}
                >
                    {title}
                </h2>
                {actions}
                {onClose && (
                    <CloseIconButton className="size-10 cursor-pointer" onClick={onClose} />
                )}
            </div>
            {fixed}
            {scroll ? (
                <div
                    data-kifu-scroll=""
                    className={cn(
                        "min-h-0 flex-1 overflow-y-auto px-2 md:px-0",
                        // 低い窓では、欄を端まで送ると続けてページが送られるようにする。
                        layout.pageHeight === layout.h && "overscroll-y-contain",
                    )}
                >
                    {children}
                </div>
            ) : (
                children
            )}
            {footer && (
                <div className="shrink-0 border-t border-border bg-background px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:px-0">
                    {footer}
                </div>
            )}
        </section>
    );
}

/** 中身をこれから作る欄。枠と閉じるだけを出す。 */
export function EmptyPanel({ title, takesFocus }: Pick<PanelProps, "title" | "takesFocus">) {
    const { actions } = useBookViewer();
    return (
        <Panel
            title={title}
            takesFocus={takesFocus}
            actions={
                <span className="sr-only" role="status">
                    {t("common.loadingMessage")}
                </span>
            }
            onClose={() => actions.setPanel("moves")}
        />
    );
}
