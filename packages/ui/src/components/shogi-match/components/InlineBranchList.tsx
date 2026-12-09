import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import type { BranchSummary } from "../utils/branchTreeUtils";

/**
 * インライン分岐リスト（本譜ビューで分岐を展開表示）
 */
export function InlineBranchList({
    branches,
    onBranchClick,
    onAnalyzeBranch,
    className,
}: {
    branches: BranchSummary[];
    onBranchClick: (branch: BranchSummary) => void;
    onAnalyzeBranch?: (branchNodeId: string) => void;
    className?: string;
}): ReactElement {
    return (
        <div className={cn("pl-2 border-l-2 border-wafuu-shu/30", className)}>
            {branches.map((branch, index) => {
                const isLast = index === branches.length - 1;
                return (
                    <div key={branch.nodeId} className="flex items-center gap-1 py-0.5">
                        {/* ツリー罫線 */}
                        <span className="text-xs text-wafuu-sumi-light/60 font-mono">
                            {isLast ? "└─" : "├─"}
                        </span>
                        {/* 分岐ボタン */}
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onBranchClick(branch);
                            }}
                            className="
                                flex items-center gap-1.5
                                text-xs text-left
                                px-1.5 py-0.5 rounded
                                hover:bg-wafuu-washi
                                transition-colors cursor-pointer
                                bg-transparent border-none
                            "
                        >
                            <span className="font-medium text-wafuu-shu">{branch.displayText}</span>
                            <span className="text-xs text-wafuu-sumi-light">
                                {t("match.inlineBranchList.branchLength", {
                                    count: branch.branchLength,
                                })}
                            </span>
                        </button>
                        {/* 分岐解析ボタン */}
                        {onAnalyzeBranch && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onAnalyzeBranch(branch.nodeId);
                                }}
                                className="text-xs px-1 py-0.5 rounded bg-muted hover:bg-accent text-wafuu-sumi-light hover:text-wafuu-sumi transition-colors"
                                title={t("match.inlineBranchList.analyzeBranchLabel")}
                            >
                                {t("match.inlineBranchList.analyzeButton")}
                            </button>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
