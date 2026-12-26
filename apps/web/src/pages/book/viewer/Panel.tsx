import { cn } from "@shogi/design-system";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import type { ReactNode, Ref } from "react";
import { useBookViewer } from "./context";
import { usePanelFocus } from "./usePanelFocus";

/** 見出しの行 (`h-11`) の高さ。 */
export const PANEL_TITLE_HEIGHT = 44;

interface PanelProps {
    title: ReactNode;
    /** 見出しの行の右。 */
    actions?: ReactNode;
    onClose?: () => void;
    /** 見出しの下で固定する行。 */
    fixed?: ReactNode;
    /** 下端に固定する行。 */
    footer?: ReactNode;
    /** false なら中身が自分で送り、`footer` も自分で置く。 */
    scroll?: boolean;
    /** false なら、開いてもフォーカスを移さない。手送りしながら見る欄で使う。 */
    takesFocus?: boolean;
    className?: string;
    children?: ReactNode;
}

interface PanelBodyProps extends Pick<PanelProps, "footer" | "className" | "children"> {
    /** 縦に送る所。 */
    ref?: Ref<HTMLDivElement>;
}

/** 縦に送れる中身と、下端に固定する行。欄を 2 列に分けるときは、列ごとに置く。 */
export function PanelBody({ footer, className, ref, children }: PanelBodyProps) {
    const { layout } = useBookViewer();
    return (
        <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", className)}>
            <div
                ref={ref}
                data-kifu-scroll=""
                className={cn(
                    "relative min-h-0 flex-1 overflow-y-auto px-2 md:px-0",
                    // 低い窓では、欄を端まで送ると続けてページが送られるようにする。
                    layout.pageHeight === layout.h && "overscroll-y-contain",
                )}
            >
                {children}
            </div>
            {footer && (
                <div className="shrink-0 border-t border-border bg-background px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:px-0">
                    {footer}
                </div>
            )}
        </div>
    );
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
    const heading = usePanelFocus(takesFocus);
    return (
        <section className={cn("flex h-full min-w-0 flex-col text-sm", className)}>
            <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-2 md:px-0">
                <h2
                    ref={heading}
                    tabIndex={-1}
                    className={cn(
                        SECTION_TITLE_CLASS,
                        "flex-1 truncate outline-none",
                        // 題だけなら短いので、狭い欄では右の操作の方を縮める。
                        typeof title === "string" ? "min-w-fit" : "min-w-0",
                    )}
                >
                    {title}
                </h2>
                {actions}
                {onClose && (
                    <CloseIconButton className="size-10 cursor-pointer" onClick={onClose} />
                )}
            </div>
            {fixed}
            {scroll ? <PanelBody footer={footer}>{children}</PanelBody> : children}
        </section>
    );
}
