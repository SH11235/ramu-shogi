import type { PlayRecord } from "@shogi/ui/record/play";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
    claimLocalGame,
    clearResumeRequest,
    type LocalGame,
    latestUnfinishedGame,
    localGamesInPlay,
    notifyLocalGames,
    type ReleaseLocalGame,
    readLocalGame,
    readResumeRequest,
    removeLocalGame,
    saveLocalGame,
    setLocalGameStudy,
    subscribeLocalGames,
} from "../lib/localGames";

/**
 * 対局画面の対局を端末に残し、指しかけの対局を続きから始められるようにする。
 * `returned` は、別の画面へ移る前に結果の画面を出していた、終えた対局と見ていた局面。
 */
export function usePlaySaves(returned?: { id: string; ply: number }) {
    const [requestedId] = useState(readResumeRequest);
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
    const [returning, setReturning] = useState(returned ?? null);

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
        clearResumeRequest();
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
            autoResume: autoResume && resumable !== null && resumable.id === requestedId,
            finished: returning && {
                ply: returning.ply,
                onShow: (): PlayRecord | null => {
                    setReturning(null);
                    const record = readLocalGame(returning.id)?.record;
                    if (!record?.result) return null;
                    lastRecordRef.current = record;
                    return record;
                },
            },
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
        /** 対局をやめて設定に戻った。指しかけとして、また続きを選べるようにする。 */
        onLeaveMatch: () => {
            // この後に作る研究ノートは、終えた対局のものではない。
            lastRecordRef.current = null;
            setSaved(false);
            releaseClaim();
        },
        /** 結果の画面を出している、端末に残した対局。 */
        finishedGameId: () => (lastRecordRef.current?.result ? lastRecordRef.current.id : null),
        /** 終えた対局から研究ノートを作った。一覧から開くときに、同じノートを開く。 */
        onStudyCreated: (studyId: string) => {
            const record = lastRecordRef.current;
            if (record?.result) setLocalGameStudy(record, studyId);
        },
    };
}
