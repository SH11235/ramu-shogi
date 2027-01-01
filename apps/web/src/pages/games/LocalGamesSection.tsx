import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import {
    ListRow,
    ListRows,
    ListRowText,
    listRowTargetClassName,
} from "@shogi/ui/primitives/list-row";
import { Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import type { useListReturn } from "../../hooks/useListReturn";
import type { LocalGame } from "../../lib/localGames";
import { confirmLocalGameDeletion } from "./deleteLocalGame";
import { localGameDate, localGameResult, localGameTitle } from "./localGameText";

interface LocalGameRowsProps {
    games: readonly LocalGame[];
    inPlay: ReadonlySet<string>;
    listReturn: ReturnType<typeof useListReturn>;
}

/** この端末で指した対局の一覧の行。 */
export function LocalGameRows({
    games,
    inPlay,
    listReturn: { selectedId, remember, restore },
}: LocalGameRowsProps): ReactElement {
    return (
        <ListRows aria-label={t("games.local.heading")}>
            {games.map((game) => {
                const { record } = game;
                const title = localGameTitle(record);
                const date = localGameDate(game);
                const playing = inPlay.has(record.id);
                return (
                    <ListRow
                        key={record.id}
                        trailing={
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={playing}
                                aria-describedby={
                                    playing ? `local-game-state-${record.id}` : undefined
                                }
                                onClick={() => void confirmLocalGameDeletion(game)}
                                aria-label={t("games.local.deleteButtonLabel", { title, date })}
                                className="px-3 text-wafuu-sumi hover:bg-destructive/10 hover:text-destructive"
                            >
                                {t("common.deleteButton")}
                            </Button>
                        }
                    >
                        <Link
                            to="/games/local/$localId"
                            params={{ localId: record.id }}
                            ref={selectedId === record.id ? restore : undefined}
                            onClick={(event) => remember(record.id, event.currentTarget)}
                            className={listRowTargetClassName}
                        >
                            <LocalGameRowText game={game} playing={playing} />
                        </Link>
                    </ListRow>
                );
            })}
        </ListRows>
    );
}

/** 端末に残した対局の、一覧の 1 行の中身。 */
export function LocalGameRowText({
    game,
    playing,
}: {
    game: LocalGame;
    playing: boolean;
}): ReactElement {
    const { record } = game;
    return (
        <ListRowText
            title={localGameTitle(record)}
            aside={localGameDate(game)}
            meta={
                <>
                    <span id={`local-game-state-${record.id}`}>
                        {playing ? t("games.local.inPlayLabel") : localGameResult(record)}
                    </span>
                    {record.result && (
                        <span className="font-mono">
                            {t("games.local.moveCount", { count: record.moves.length })}
                        </span>
                    )}
                </>
            }
        />
    );
}
