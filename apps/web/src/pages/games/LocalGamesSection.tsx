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
import { SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { useLocalGames } from "../../hooks/useLocalGames";
import { MAX_LOCAL_GAMES } from "../../lib/localGames";
import { confirmLocalGameDeletion } from "./deleteLocalGame";
import { localGameDate, localGameResult, localGameTitle } from "./localGameText";

/** この端末で指した対局の一覧。1 局も無ければ何も出さない。 */
export function LocalGamesSection(): ReactElement | null {
    const { games, inPlay } = useLocalGames();
    if (games.length === 0) return null;
    return (
        <section aria-labelledby="local-games-heading" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h2 id="local-games-heading" className={SECTION_TITLE_CLASS}>
                    {t("games.local.heading")}
                </h2>
                <p className="text-xs text-wafuu-sumi-light">
                    {t("games.local.limitNote", { count: MAX_LOCAL_GAMES })}
                </p>
            </div>
            <ListRows>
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
                                className={listRowTargetClassName}
                            >
                                <ListRowText
                                    title={title}
                                    aside={date}
                                    meta={
                                        <>
                                            <span id={`local-game-state-${record.id}`}>
                                                {playing
                                                    ? t("games.local.inPlayLabel")
                                                    : localGameResult(record)}
                                            </span>
                                            {record.result && (
                                                <span className="font-mono">
                                                    {t("games.local.moveCount", {
                                                        count: record.moves.length,
                                                    })}
                                                </span>
                                            )}
                                        </>
                                    }
                                />
                            </Link>
                        </ListRow>
                    );
                })}
            </ListRows>
        </section>
    );
}
