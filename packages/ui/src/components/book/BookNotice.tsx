import { useEffect, useEffectEvent } from "react";
import { CloseIconButton } from "../close-icon-button";

export interface BookNoticeProps {
    message: string;
    /** 3 秒で消さず、押すか × で閉じるまで出す。 */
    persistent?: boolean;
    action?: { label: string; onSelect: () => void };
    onDismiss: () => void;
}

export function BookNotice({ message, persistent = false, action, onDismiss }: BookNoticeProps) {
    const dismiss = useEffectEvent(onDismiss);
    useEffect(() => {
        if (persistent || !message) return;
        const timer = setTimeout(() => dismiss(), 3000);
        return () => clearTimeout(timer);
    }, [persistent, message]);
    return (
        <div
            role="status"
            className="flex min-h-10 items-center gap-2 rounded-md bg-background px-2 text-sm text-wafuu-sumi shadow-panel"
        >
            <span className="flex-1 text-balance [word-break:auto-phrase]">{message}</span>
            {action && (
                <button
                    type="button"
                    className="min-h-10 min-w-10 shrink-0 cursor-pointer text-wafuu-ai"
                    onClick={() => {
                        onDismiss();
                        action.onSelect();
                    }}
                >
                    {action.label}
                </button>
            )}
            {persistent && (
                <CloseIconButton className="size-10 cursor-pointer" onClick={onDismiss} />
            )}
        </div>
    );
}
