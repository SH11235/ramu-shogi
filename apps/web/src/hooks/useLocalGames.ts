import { useEffect, useState } from "react";
import {
    type LocalGame,
    listLocalGames,
    localGamesInPlay,
    subscribeLocalGames,
} from "../lib/localGames";

/** 端末に残した対局と、いま別のタブで指している対局の ID。別のタブでの変化にも追従する。 */
export function useLocalGames(): { games: LocalGame[]; inPlay: ReadonlySet<string> } {
    const [games, setGames] = useState(listLocalGames);
    const [inPlay, setInPlay] = useState<ReadonlySet<string>>(new Set());
    useEffect(() => {
        const refresh = () => {
            setGames(listLocalGames());
            void localGamesInPlay().then(setInPlay);
        };
        refresh();
        window.addEventListener("focus", refresh);
        const unsubscribe = subscribeLocalGames(refresh);
        return () => {
            window.removeEventListener("focus", refresh);
            unsubscribe();
        };
    }, []);
    return { games, inPlay };
}
