import type { Player } from "@shogi/app-core";
import type { EngineInfoEvent } from "@shogi/engine-client";
import { formatNumber, t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useState } from "react";
import { formatEval, toEngineSearchSummary } from "../utils/kifFormat";
import { BottomSheet } from "./BottomSheet";

interface SearchInfoPanelProps {
    side: Player;
    info: EngineInfoEvent;
    /** モバイルは通常フローの要約とタップで開く詳細を表示する。 */
    isMobile?: boolean;
}

const formatCount = (value: number | undefined): string => {
    if (value === undefined) return "-";
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
    return String(value);
};

export function SearchInfoPanel({
    side,
    info,
    isMobile = false,
}: SearchInfoPanelProps): ReactElement {
    const [detailsOpen, setDetailsOpen] = useState(false);
    const { scoreCp, scoreMate } = toEngineSearchSummary(info, side);
    const depth =
        info.depth === undefined
            ? "-"
            : info.seldepth === undefined
              ? String(info.depth)
              : `${info.depth}/${info.seldepth}`;
    const details = (
        <div className="text-xs">
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums">
                <span>
                    {side === "sente" ? "▲" : "△"} {t("match.searchInfo.thinkingLabel")}
                </span>
                <span>{t("match.searchInfo.depthValue", { value: depth })}</span>
                <span>
                    {t("match.searchInfo.evaluationValue", {
                        value: formatEval(scoreCp, scoreMate) || "-",
                    })}
                </span>
                <span>nodes {formatCount(info.nodes)}</span>
                <span>NPS {formatCount(info.nps)}</span>
                <span>
                    {t("match.searchInfo.timeValue", {
                        value:
                            info.timeMs === undefined
                                ? "-"
                                : t("match.searchInfo.elapsedSeconds", {
                                      seconds: formatNumber(info.timeMs / 1000, {
                                          minimumFractionDigits: 1,
                                          maximumFractionDigits: 1,
                                      }),
                                  }),
                    })}
                </span>
                <span>hash {info.hashfull === undefined ? "-" : `${info.hashfull}‰`}</span>
            </div>
            {info.pv && info.pv.length > 0 && (
                <div className="truncate pt-1 text-wafuu-sumi-light">
                    PV {info.pv.slice(0, 8).join(" ")}
                </div>
            )}
        </div>
    );
    if (isMobile) {
        return (
            <>
                <button
                    type="button"
                    className="flex min-h-10 w-full flex-wrap items-center justify-between gap-x-2 rounded-lg border border-border bg-card px-2 py-1 text-xs tabular-nums"
                    onClick={() => setDetailsOpen(true)}
                    aria-label={t("match.searchInfo.detailsLabel")}
                >
                    <span>
                        {side === "sente" ? "▲" : "△"} {t("match.searchInfo.thinkingLabel")}
                    </span>
                    <span>NPS {formatCount(info.nps)}</span>
                    <span>{t("match.searchInfo.depthValue", { value: info.depth ?? "-" })}</span>
                    <span>{t("match.searchInfo.detailsButton")}</span>
                </button>
                <BottomSheet
                    open={detailsOpen}
                    onOpenChange={setDetailsOpen}
                    title={t("match.searchInfo.title")}
                >
                    {details}
                </BottomSheet>
            </>
        );
    }
    return (
        <aside className="fixed bottom-3 left-1/2 z-40 w-[min(44rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-lg border border-border bg-card/95 p-2 text-wafuu-sumi shadow-panel">
            {details}
        </aside>
    );
}
