import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { RamRunningIcon } from "../ram-running-icon";
import { summarizeAiHintEval } from "../shogi-match/components/AiHintPanel";
import { formatEval, mateScoreSide } from "../shogi-match/utils/kifFormat";

// 横 22 ドットの絵を、まわりの文字 1 字と少しの幅（1.25em）に収める
const AI_ICON_DOT_SIZE = 1.25 / 22;

/** スマホで AI 解析のシートを閉じているときの、最善手の評価値。 */
export function AnalysisSummaryBar({
    evalCp,
    evalMate,
    onOpen,
}: {
    evalCp?: number;
    evalMate?: number;
    onOpen: () => void;
}): ReactElement {
    const { percent } = summarizeAiHintEval(evalCp, evalMate);
    const gote = evalMate != null ? mateScoreSide(evalMate) === "gote" : (evalCp ?? 0) < 0;
    return (
        <button
            type="button"
            onClick={onOpen}
            className="md:hidden flex items-center gap-2 rounded-md border border-border bg-card/80 px-3 py-1.5 text-xs w-full"
        >
            <RamRunningIcon dotSize={AI_ICON_DOT_SIZE} dotUnit="em" running={false} />
            <div className="flex-1 h-1.5 rounded-full bg-wafuu-ai overflow-hidden">
                <div
                    className="h-full bg-wafuu-shu transition-all duration-300"
                    style={{ width: `${percent}%` }}
                />
            </div>
            <span
                className={`font-mono tabular-nums shrink-0 whitespace-nowrap ${gote ? "text-wafuu-ai" : "text-wafuu-shu"}`}
            >
                {formatEval(evalCp, evalMate) || "---"}
            </span>
            <span className="text-wafuu-sumi-light shrink-0">
                {t("onlineGame.analysis.detailsButton")}
            </span>
        </button>
    );
}
