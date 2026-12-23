import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";
import type { TsumeMark } from "./useTsumeProgress";

/** 解いた問題 (朱) と挑戦中の問題 (薄墨) の印。盤に押す判子と同じ肉球 */
export function PawMark({
    mark,
    className,
}: {
    mark: TsumeMark | null;
    className?: string;
}): ReactElement | null {
    if (!mark) return null;
    return (
        <svg
            aria-hidden="true"
            viewBox="2 3 20 16"
            className={cn(
                "h-3.5 w-4",
                mark === "solved" ? "fill-wafuu-shu" : "fill-wafuu-sumi/45",
                className,
            )}
        >
            <ellipse cx="12" cy="14.6" rx="4.6" ry="3.8" />
            <ellipse cx="5.6" cy="9.8" rx="1.8" ry="2.3" />
            <ellipse cx="9.4" cy="6.2" rx="1.8" ry="2.3" />
            <ellipse cx="14.6" cy="6.2" rx="1.8" ry="2.3" />
            <ellipse cx="18.4" cy="9.8" rx="1.8" ry="2.3" />
        </svg>
    );
}
