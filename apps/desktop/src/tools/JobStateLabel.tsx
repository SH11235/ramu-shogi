import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { type JobKind, type JobMark, jobKindView } from "./jobState";

const TONE_CLASSES = {
    sumi: { mark: "text-wafuu-sumi", word: "text-wafuu-sumi" },
    success: { mark: "text-status-success", word: "text-wafuu-sumi" },
    destructive: { mark: "text-destructive", word: "text-destructive" },
    muted: { mark: "text-wafuu-sumi-light", word: "text-wafuu-sumi-light" },
    warning: { mark: "text-status-warning", word: "text-status-warning" },
} as const;

function MarkSvg({
    className,
    thin,
    children,
}: {
    className: string;
    thin?: boolean;
    children: ReactNode;
}): ReactElement {
    return (
        <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth={thin ? 1.8 : 2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={className}
        >
            {children}
        </svg>
    );
}

function Mark({ mark, className }: { mark: JobMark; className: string }): ReactElement {
    switch (mark) {
        case "spinner":
            return (
                <MarkSvg className={cn(className, "animate-spin motion-reduce:animate-none")}>
                    <circle cx="8" cy="8" r="6" opacity="0.25" />
                    <path d="M8 2a6 6 0 0 1 6 6" />
                </MarkSvg>
            );
        case "check":
            return (
                <MarkSvg className={className}>
                    <path d="M3 8.5 6.5 12 13 4.5" />
                </MarkSvg>
            );
        case "cross":
            return (
                <MarkSvg className={className}>
                    <path d="M4 4l8 8M12 4l-8 8" />
                </MarkSvg>
            );
        case "square":
            return (
                <MarkSvg className={className}>
                    <rect x="4" y="4" width="8" height="8" rx="1" />
                </MarkSvg>
            );
        case "triangle":
            return (
                <MarkSvg thin className={className}>
                    <path d="M8 2.2 14.3 13H1.7z" />
                    <path d="M8 6.5v3.2M8 11.4v.2" />
                </MarkSvg>
            );
        case "question":
            return (
                <MarkSvg thin className={className}>
                    <circle cx="8" cy="8" r="6" />
                    <path d="M6.4 6.4a1.7 1.7 0 1 1 2.4 1.6c-.5.3-.8.6-.8 1.2M8 11.4v.2" />
                </MarkSvg>
            );
    }
}

/** ジョブの状態を小さな印と言葉で示す。行や面は塗らない。 */
export function JobStateLabel({
    kind,
    className,
}: {
    kind: JobKind;
    className?: string;
}): ReactElement {
    const view = jobKindView(kind);
    const tone = TONE_CLASSES[view.tone];
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold",
                tone.word,
                className,
            )}
        >
            <Mark mark={view.mark} className={cn("h-3.5 w-3.5 shrink-0", tone.mark)} />
            {t(view.label)}
        </span>
    );
}
