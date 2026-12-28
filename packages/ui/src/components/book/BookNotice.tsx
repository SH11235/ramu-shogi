import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { CloseIconButton } from "../close-icon-button";
import { setNoticeSpace } from "./noticeSpace";

/** 読むだけの知らせと、押すボタンのある知らせを、出しておく時間。 */
const SHOWN_MS = 3000;
const ACTION_SHOWN_MS = 10_000;

export interface BookNoticeProps {
    message: string;
    /** 時間で消さず、押すか × で閉じるまで出す。 */
    persistent?: boolean;
    action?: { label: string; onSelect: () => void };
    onDismiss: () => void;
}

export function BookNotice({ message, persistent = false, action, onDismiss }: BookNoticeProps) {
    const dismiss = useEffectEvent(onDismiss);
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    // 読んでいるか、ボタンを押そうとしている間は、時間を数えない。
    const stays = persistent || !message || hovered || focused;
    const shownMs = action ? ACTION_SHOWN_MS : SHOWN_MS;
    useEffect(() => {
        if (stays) return;
        const timer = setTimeout(() => dismiss(), shownMs);
        return () => clearTimeout(timer);
    }, [stays, shownMs]);
    const box = useRef<HTMLDivElement>(null);
    const takesRoom = persistent || action !== undefined;
    useLayoutEffect(() => {
        const element = box.current;
        if (!takesRoom || !element) return;
        const measure = () =>
            setNoticeSpace(window.innerHeight - element.getBoundingClientRect().top);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => {
            observer.disconnect();
            setNoticeSpace(0);
        };
    }, [takesRoom]);
    return (
        <div
            ref={box}
            role="status"
            // 指で触れた所は、離れた知らせが来ないことがある。
            onPointerEnter={({ pointerType }) => setHovered(pointerType === "mouse")}
            onPointerLeave={() => setHovered(false)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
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
