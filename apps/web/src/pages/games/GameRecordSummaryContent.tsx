import type { GameRecordSummary } from "@shogi/api-contract";
import { ListRowText } from "@shogi/ui/components/list-row";
import type { ReactElement } from "react";
import {
    formatGameDate,
    formatGameResult,
    SOURCE_LABELS,
    VISIBILITY_LABELS,
} from "./gameResultUtils";

export const gamePlayersLabel = (game: GameRecordSummary): string =>
    game.participants.map((participant) => participant.displayNameSnapshot).join(" vs ");

/** 棋譜の一覧の 1 行の文字（対局者 + 結果・日時・公開範囲・種類）。リンクやボタンで包んで使う。 */
export function GameRecordSummaryContent({
    game,
    showOwnership = true,
}: {
    game: GameRecordSummary;
    /** 自分の棋譜の一覧では、公開範囲と棋譜の種類も出す。 */
    showOwnership?: boolean;
}): ReactElement {
    return (
        <ListRowText
            title={gamePlayersLabel(game)}
            meta={
                <>
                    <span>{formatGameResult(game)}</span>
                    {/* 終わった対局は終了日時だけ（作成日時は対局を始めた時刻でほぼ同じ）。 */}
                    <span>
                        {game.finishedAt
                            ? formatGameDate(game.finishedAt)
                            : `作成 ${formatGameDate(game.createdAt)}`}
                    </span>
                    {showOwnership && <span>{VISIBILITY_LABELS[game.visibility]}</span>}
                    {showOwnership && <span>{SOURCE_LABELS[game.source]}</span>}
                </>
            }
        />
    );
}
