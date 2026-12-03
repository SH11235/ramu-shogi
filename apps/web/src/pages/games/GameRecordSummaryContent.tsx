import type { GameRecordSummary } from "@shogi/api-contract";
import type { ReactElement } from "react";
import {
    formatGameDate,
    formatGameResult,
    SOURCE_LABELS,
    VISIBILITY_LABELS,
} from "./gameResultUtils";

/** 自分の対局の一覧の 1 件の中身（公開範囲・種類・対局者・結果・日時）。リンクやボタンで包んで使う。 */
export function GameRecordSummaryContent({ game }: { game: GameRecordSummary }): ReactElement {
    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-muted px-2 py-1 text-wafuu-sumi-light">
                    {VISIBILITY_LABELS[game.visibility]}
                </span>
                <span className="rounded-full bg-muted px-2 py-1 text-wafuu-sumi-light">
                    {SOURCE_LABELS[game.source]}
                </span>
            </div>

            <div className="flex flex-col gap-1">
                <h2 className="text-base font-semibold text-wafuu-sumi">
                    {game.participants
                        .map((participant) => participant.displayNameSnapshot)
                        .join(" vs ")}
                </h2>
                <p className="text-sm text-wafuu-sumi-light">{formatGameResult(game)}</p>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-wafuu-sumi-light">
                {/* 終わった対局は終了日時だけ（作成日時は対局を始めた時刻でほぼ同じ）。 */}
                <span>終了: {formatGameDate(game.finishedAt, "未完了")}</span>
                {!game.finishedAt && <span>作成: {formatGameDate(game.createdAt)}</span>}
            </div>
        </div>
    );
}
