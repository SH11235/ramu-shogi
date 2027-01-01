import type { ShogiMatch } from "@shogi/ui";
import type { PlayRecord } from "@shogi/ui/record/play";
import type { HistoryState } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
    claimLocalGame,
    type LocalGame,
    latestUnfinishedGame,
    localGamesInPlay,
    notifyLocalGames,
    type ReleaseLocalGame,
    readLocalGame,
    removeLocalGame,
    saveLocalGame,
    subscribeLocalGames,
} from "../lib/localGames";
import { readResumeRequest } from "../lib/playHandoff";

declare module "@tanstack/react-router" {
    interface HistoryState {
        /** 研究ノートへ移る前に終えた対局。戻ってきたら、その結果の画面を開く */
        finishedGameId?: string;
    }
}

type PlayPhase = Parameters<NonNullable<Parameters<typeof ShogiMatch>[0]["onPlayPhaseChange"]>>[0];

function readFinishedGame(): PlayRecord | null {
    const id = (window.history.state as HistoryState | null)?.finishedGameId;
    const record = typeof id === "string" ? readLocalGame(id)?.record : null;
    return record?.result ? record : null;
}

function forgetFinishedGame(): void {
    const state = { ...(window.history.state as HistoryState | null) };
    if (state.finishedGameId === undefined) return;
    delete state.finishedGameId;
    window.history.replaceState(state, "");
}

/** 対局画面の対局を端末に残し、指しかけの対局を続きから始められるようにする。 */
export function usePlaySaves() {
    const [requestedId] = useState(readResumeRequest);
    const [finished] = useState(() => (requestedId === null ? readFinishedGame() : null));
    const [autoResume, setAutoResume] = useState(requestedId !== null);
    const [resumable, setResumable] = useState<PlayRecord | null>(() => {
        // 案内の行が後から割り込まないよう、別のタブの確認を待たずに出し、使えなければ下げる。
        const requested = requestedId === null ? null : readLocalGame(requestedId);
        const game = requested?.record.result === null ? requested : latestUnfinishedGame();
        return game?.record ?? null;
    });
    const [saved, setSaved] = useState(false);
    const claimRef = useRef<{ id: string; release: Promise<ReleaseLocalGame | null> } | null>(null);
    // 画面を離れるときの最後の記録で、外した印を付け直さない。
    const leftRef = useRef(false);
    const lastRecordRef = useRef<PlayRecord | null>(null);
    const phaseRef = useRef<PlayPhase>("setup");

    const refresh = useEffectEvent(async () => {
        const requested = autoResume && requestedId ? readLocalGame(requestedId) : null;
        const playing = await localGamesInPlay();
        const canResume = (game: LocalGame | null) =>
            game?.record.result === null && !playing.has(game.record.id) ? game.record : null;
        const chosen = canResume(requested);
        // 選んだ対局が消えていたら、勝手にほかの対局を始めず、案内だけを出す。
        if (!chosen) setAutoResume(false);
        setResumable(chosen ?? canResume(latestUnfinishedGame()));
    });
    useEffect(() => {
        void refresh();
        // 自分が指している間は続きの案内を出さないので、1 手ごとに残した対局を読み直さない。
        // 指し終えて印を外すと、改めて知らせが来る。
        const update = () => {
            if (!claimRef.current) void refresh();
        };
        // 別のタブが対局をやめたことは、このタブに戻ってきたときに分かればよい。
        window.addEventListener("focus", update);
        const unsubscribe = subscribeLocalGames(update);
        return () => {
            window.removeEventListener("focus", update);
            unsubscribe();
        };
    }, []);

    const releaseClaim = () => {
        const claim = claimRef.current;
        claimRef.current = null;
        void claim?.release.then(async (release) => {
            await release?.();
            // 指しかけの案内は、印が外れてから出せる。
            notifyLocalGames();
        });
    };
    useEffect(() => {
        leftRef.current = false;
        return () => {
            leftRef.current = true;
            releaseClaim();
        };
    }, []);

    const claim = (id: string) => {
        if (claimRef.current?.id === id) return claimRef.current.release;
        releaseClaim();
        const release = claimLocalGame(id);
        claimRef.current = { id, release };
        return release;
    };

    return {
        saves: {
            saved,
            resumable,
            finished,
            autoResume: autoResume && resumable !== null && resumable.id === requestedId,
            onChange: (record: PlayRecord) => {
                lastRecordRef.current = record;
                if (record.result === null && !leftRef.current) void claim(record.id);
                setSaved(saveLocalGame(record));
                if (record.result !== null) releaseClaim();
            },
            onDiscard: (id: string) => {
                lastRecordRef.current = null;
                setSaved(false);
                if (readLocalGame(id)) removeLocalGame(id);
            },
            onResumeFailed: releaseClaim,
            onResume: async (): Promise<PlayRecord | null> => {
                setAutoResume(false);
                if (!resumable) return null;
                const release = await claim(resumable.id);
                if (!release) {
                    claimRef.current = null;
                    return null;
                }
                // 案内を出した後に、別のタブが続きを指して閉じていることがある。
                const latest = readLocalGame(resumable.id)?.record;
                if (latest?.result === null) return latest;
                releaseClaim();
                return null;
            },
        },
        /** 対局の画面の進み具合が変わった。 */
        onPhaseChange: (phase: PlayPhase) => {
            const previous = phaseRef.current;
            phaseRef.current = phase;
            // 開いた直後の「設定」では消さない（終えた対局を、まだ盤に戻している）。
            if (phase === "playing" || (phase === "setup" && previous !== "setup")) {
                forgetFinishedGame();
            }
            // 対局を挟まずに結果へ進むのは、終えた対局を戻したときだけ。
            if (phase === "finished" && previous === "setup") lastRecordRef.current = finished;
            if (phase !== "setup") return;
            // 対局をやめて設定に戻った。指しかけとして、また続きを選べるようにする。
            // この後に作る研究ノートは、終えた対局のものではない。
            lastRecordRef.current = null;
            setSaved(false);
            releaseClaim();
        },
        /** いま結果を見ている、端末に残した対局。 */
        finishedGame: (): LocalGame | null => {
            const record = lastRecordRef.current;
            return record?.result ? readLocalGame(record.id) : null;
        },
    };
}
