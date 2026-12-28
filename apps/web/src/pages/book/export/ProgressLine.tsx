import { Progress } from "@shogi/ui/components/progress";

/** 細い進みの線。 */
export function ProgressLine({ percent, label }: { percent: number; label: string }) {
    return (
        <Progress
            value={percent}
            aria-label={label}
            className="h-1"
            // 遅れて伸びると、横に書いた割合と合わない。
            indicatorClassName="bg-wafuu-sumi transition-none"
        />
    );
}
