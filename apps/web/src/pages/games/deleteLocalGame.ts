import { t } from "@shogi/i18n";
import { confirmDialog } from "../../components/AppDialogs";
import {
    claimLocalGame,
    type LocalGame,
    notifyLocalGames,
    removeLocalGame,
} from "../../lib/localGames";
import { localGameDate, localGameTitle } from "./localGameText";

/** 確かめてから対局を消す。消したら true。 */
export async function confirmLocalGameDeletion(game: LocalGame): Promise<boolean> {
    const ok = await confirmDialog({
        title: t("games.local.deleteTitle"),
        description: t("games.local.deleteDescription", {
            title: localGameTitle(game.record),
            date: localGameDate(game),
        }),
        actionLabel: t("common.deleteButton"),
    });
    if (!ok) return false;
    // 確かめている間に、別のタブが続きを指し始めていることがある。
    const release = await claimLocalGame(game.record.id);
    if (!release) {
        notifyLocalGames();
        return false;
    }
    removeLocalGame(game.record.id);
    await release();
    return true;
}
