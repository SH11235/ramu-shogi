import type { ReactElement } from "react";
import { CloseIconButton } from "./close-icon-button";

/**
 * できなかった操作の理由。一覧や入力欄を押し下げないよう、ページの見出しの高さに重ねて出す。
 */
export function OverlayError({
    message,
    onDismiss,
}: {
    message: string | null;
    onDismiss: () => void;
}): ReactElement | null {
    if (!message) return null;
    return (
        <div className="pointer-events-none fixed inset-x-0 top-12 z-notice flex justify-center px-3">
            <div
                role="alert"
                className="pointer-events-auto flex max-w-[min(36rem,100%)] items-center gap-2 rounded-lg border border-destructive/40 bg-card py-1 pl-3 pr-1 text-sm text-destructive shadow-panel"
            >
                <p title={message} className="line-clamp-2 min-w-0 flex-1">
                    {message}
                </p>
                <CloseIconButton onClick={onDismiss} />
            </div>
        </div>
    );
}
