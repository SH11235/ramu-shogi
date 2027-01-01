import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import type { KifuViewMode, SelectedBranch } from "../hooks/useKifuViewState";

/**
 * 棋譜パネルのビュー切り替えタブ（本譜 / 変化 / 選択した分岐）
 */
export function KifuViewModeTabs({
    viewMode,
    branchCount,
    selectedBranch,
    onChange,
    trailing,
    className,
}: {
    viewMode: KifuViewMode;
    branchCount: number;
    selectedBranch: SelectedBranch | null;
    onChange: (mode: KifuViewMode) => void;
    /** 行の右端に置く、いまの手の分岐の切り替え。無い手でも場所を取り、手を送ってもタブを動かさない。 */
    trailing?: ReactNode;
    className?: string;
}): ReactElement {
    return (
        <div className={cn("flex items-center gap-1.5 border-b border-border", className)}>
            {/* 本譜タブ */}
            <button
                type="button"
                onClick={() => onChange("main")}
                className={`
                    flex-auto whitespace-nowrap py-1.5 text-xs transition-all duration-150
                    relative
                    ${
                        viewMode === "main"
                            ? "text-wafuu-shu font-medium"
                            : "text-wafuu-sumi-light hover:text-wafuu-sumi hover:bg-wafuu-washi"
                    }
                `}
            >
                {t("match.kifuView.mainLineTab")}
                {viewMode === "main" && (
                    <span className="absolute bottom-[-1px] left-[20%] right-[20%] h-0.5 bg-wafuu-shu rounded-t" />
                )}
            </button>
            {/* 変化タブ */}
            <button
                type="button"
                onClick={() => onChange("branches")}
                className={`
                    flex-auto whitespace-nowrap py-1.5 text-xs transition-all duration-150
                    relative
                    ${
                        viewMode === "branches"
                            ? "text-wafuu-shu font-medium"
                            : "text-wafuu-sumi-light hover:text-wafuu-sumi hover:bg-wafuu-washi"
                    }
                `}
            >
                {t("match.kifuView.branchesTab")}
                <span className="ml-1 text-xs text-wafuu-sumi-light">({branchCount})</span>
                {viewMode === "branches" && (
                    <span className="absolute bottom-[-1px] left-[20%] right-[20%] h-0.5 bg-wafuu-shu rounded-t" />
                )}
            </button>
            {/* 選択した分岐タブ（分岐が選択されている場合のみ表示） */}
            {selectedBranch && (
                <button
                    type="button"
                    onClick={() => onChange("selectedBranch")}
                    className={`
                        flex-auto whitespace-nowrap py-1.5 text-xs transition-all duration-150
                        relative max-w-[40%] truncate
                        ${
                            viewMode === "selectedBranch"
                                ? "text-wafuu-shu font-medium"
                                : "text-wafuu-sumi-light hover:text-wafuu-sumi hover:bg-wafuu-washi"
                        }
                    `}
                    title={selectedBranch.tabLabel}
                >
                    {selectedBranch.tabLabel}
                    {viewMode === "selectedBranch" && (
                        <span className="absolute bottom-[-1px] left-[20%] right-[20%] h-0.5 bg-wafuu-shu rounded-t" />
                    )}
                </button>
            )}
            <div className="flex h-8 min-w-[5.75rem] shrink-0 items-center justify-end">
                {trailing}
            </div>
        </div>
    );
}
