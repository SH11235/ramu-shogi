import type { GameRecordSummary } from "@shogi/api-contract";
import { t } from "@shogi/i18n";
import { ListRowText } from "@shogi/ui/components/list-row";
import type { ReactElement } from "react";
import {
    formatGameDateShort,
    formatGameResult,
    SOURCE_LABELS,
    VISIBILITY_LABELS,
} from "./gameResultUtils";

const gamePlayersLabel = (game: GameRecordSummary): string =>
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
            // 終わった対局は終了日時だけ（作成日時は対局を始めた時刻でほぼ同じ）。
            aside={
                game.finishedAt
                    ? formatGameDateShort(game.finishedAt)
                    : t("games.summary.createdAt", { date: formatGameDateShort(game.createdAt) })
            }
            meta={
                <>
                    <span>{formatGameResult(game)}</span>
                    {showOwnership && <span>{t(VISIBILITY_LABELS[game.visibility])}</span>}
                    {showOwnership && <span>{t(SOURCE_LABELS[game.source])}</span>}
                </>
            }
        />
    );
}
