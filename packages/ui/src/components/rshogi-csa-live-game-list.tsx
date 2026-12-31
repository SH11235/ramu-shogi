import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
/**
 * rshogi CSA 進行中対局一覧の行。
 *
 * Web/Desktop 両方から共通で使う。表示用のフォーマットだけ担当し、取得・ページ送り・
 * 0 件や失敗の知らせは、一覧の枠と足を持つ呼び出し側で行う。
 *
 * 入力データ (`RshogiLiveGameSummary`) は match-client の decode 層通過後の
 * camelCase + epoch_ms 形式で受け取る前提。終局済一覧 (`RshogiCsaGameList`) と
 * 異なり、進行中対局には結果・手数が無いため「対局中」と出す。
 */

import type { RshogiLiveGameSummary, RshogiTimeControl } from "@shogi/match-client";
import type { ReactElement } from "react";
import { ListRow, ListRows, ListRowText, listRowTargetClassName } from "./list-row";
import type { RshogiGameRowFocus } from "./rshogi-csa-game-list";
import { RshogiMatchup } from "./rshogi-csa-matchup";
import { formatRshogiTimeControl } from "./rshogi-csa-time-control";
import { RshogiVenueBadge } from "./rshogi-csa-venue";

interface RshogiCsaLiveGameListProps {
    returnFocus?: RshogiGameRowFocus;
    games: RshogiLiveGameSummary[];
    /** 一覧を見ている間に終局した対局。行を残し、印だけを「終局」に替える。 */
    endedIds: ReadonlySet<string>;
    /** 行クリック時に gameId と押した行を返す。 */
    onSelectGame: (gameId: string, element: HTMLElement) => void;
}

const pad2 = (n: number): string => n.toString().padStart(2, "0");

/** 数字だけの日時 (言語によらず同じ書き方。一覧の幅を言語で変えない)。ローカル時刻 */
const formatStartedAt = (epochMs: number | undefined): string => {
    if (epochMs === undefined) return t("viewer.metadata.unknownLabel");
    const d = new Date(epochMs);
    if (Number.isNaN(d.getTime())) return t("viewer.metadata.unknownLabel");
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const formatClockSummary = (clock: RshogiTimeControl | undefined): string =>
    clock ? formatRshogiTimeControl(clock) : t("viewer.metadata.unknownTimeControlLabel");

export function RshogiCsaLiveGameList({
    returnFocus,
    games,
    endedIds,
    onSelectGame,
}: RshogiCsaLiveGameListProps): ReactElement {
    return (
        <ListRows aria-label={t("viewer.liveList.listLabel")}>
            {games.map((game) => (
                <ListRow key={game.gameId}>
                    <button
                        type="button"
                        onClick={(event) => onSelectGame(game.gameId, event.currentTarget)}
                        ref={returnFocus?.gameId === game.gameId ? returnFocus.ref : undefined}
                        className={listRowTargetClassName}
                    >
                        <ListRowText
                            title={
                                <RshogiMatchup
                                    senteName={game.senteName}
                                    goteName={game.goteName}
                                />
                            }
                            aside={formatStartedAt(game.startedAtMs)}
                            meta={
                                <>
                                    <span
                                        className={cn(
                                            "inline-flex items-center rounded-md bg-wafuu-washi-warm px-1.5 font-medium",
                                            endedIds.has(game.gameId)
                                                ? "text-wafuu-sumi"
                                                : "text-wafuu-shu",
                                        )}
                                    >
                                        {endedIds.has(game.gameId)
                                            ? t("viewer.result.finishedLabel")
                                            : t("viewer.liveList.playingLabel")}
                                    </span>
                                    <RshogiVenueBadge source={game.source} />
                                    <span>{formatClockSummary(game.timeControl)}</span>
                                </>
                            }
                        />
                    </button>
                </ListRow>
            ))}
        </ListRows>
    );
}
