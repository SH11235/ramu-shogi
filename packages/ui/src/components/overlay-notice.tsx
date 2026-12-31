import type { ReactElement, ReactNode } from "react";
import { CloseIconButton } from "./close-icon-button";

/**
 * 一覧の足（`ListFrame` の `footer`）のすぐ上に重ねて出す知らせ。見出しの行の操作と、足の操作を隠さず、一覧を
 * 押し下げない。
 */
export function OverlayNotice({ children }: { children: ReactNode }): ReactElement {
    return (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] z-notice flex justify-center px-3 page-fill:bottom-[68px]">
            {children}
        </div>
    );
}

/** できなかった操作の理由。閉じるまで出しておく。 */
export function OverlayError({
    message,
    onDismiss,
}: {
    message: string | null;
    onDismiss: () => void;
}): ReactElement | null {
    if (!message) return null;
    return (
        <OverlayNotice>
            <div
                role="alert"
                className="pointer-events-auto flex max-w-[min(36rem,100%)] items-center gap-2 rounded-lg border border-destructive/40 bg-card py-1 pl-3 pr-1 text-sm text-destructive shadow-panel"
            >
                <p title={message} className="line-clamp-3 min-w-0 flex-1">
                    {message}
                </p>
                <CloseIconButton onClick={onDismiss} />
            </div>
        </OverlayNotice>
    );
}
