import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Switch } from "../../switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../tooltip";

/** 棋譜パネルの評価値表示トグル（凡例のツールチップ付き）。 */
export function KifuEvalToggle({
    showEval,
    onShowEvalChange,
}: {
    showEval: boolean;
    onShowEvalChange: (show: boolean) => void;
}): ReactElement {
    return (
        <label
            htmlFor="kifu-eval-toggle"
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-1 py-1 transition-colors hover:bg-muted/50"
        >
            <span
                className={cn(
                    "text-xs font-medium transition-colors",
                    showEval ? "text-wafuu-sumi" : "text-wafuu-sumi-light",
                )}
            >
                {t("match.kifuEval.heading")}
            </span>
            <Switch
                id="kifu-eval-toggle"
                checked={showEval}
                onCheckedChange={onShowEvalChange}
                aria-label={t("match.kifuEval.showEvaluationLabel")}
            />
            {/* 評価値の凡例インフォアイコン */}
            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        className="
                            inline-flex items-center justify-center
                            w-4 h-4 rounded-full
                            text-xs text-wafuu-sumi-light
                            border border-wafuu-sumi-light/30
                            hover:bg-muted hover:text-wafuu-sumi
                            cursor-help transition-colors
                            bg-transparent
                        "
                        aria-label={t("match.kifuEval.helpButton")}
                    >
                        ?
                    </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-[220px]">
                    <div className="space-y-1.5 text-xs">
                        <div className="font-medium">{t("match.kifuEval.helpTitle")}</div>
                        <div className="space-y-0.5">
                            <div>
                                <span className="text-wafuu-shu">
                                    {t("match.kifuEval.positiveLabel")}
                                </span>
                                <span className="text-wafuu-sumi-light ml-1">
                                    {t("match.kifuEval.senteAdvantageLabel")}
                                </span>
                            </div>
                            <div>
                                <span className="text-wafuu-ai">
                                    {t("match.kifuEval.negativeLabel")}
                                </span>
                                <span className="text-wafuu-sumi-light ml-1">
                                    {t("match.kifuEval.goteAdvantageLabel")}
                                </span>
                            </div>
                        </div>
                        <div className="text-wafuu-sumi-light text-xs pt-1 border-t border-border">
                            {t("match.kifuEval.hoverDetailsMessage")}
                        </div>
                    </div>
                </TooltipContent>
            </Tooltip>
        </label>
    );
}
