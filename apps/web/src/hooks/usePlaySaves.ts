import type { PlayRecord } from "@shogi/ui/record/play";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
    claimLocalGame,
    clearResumeRequest,
    latestUnfinishedGame,
    localGamesInPlay,
    notifyLocalGames,
    type ReleaseLocalGame,
    readLocalGame,
    readResumeRequest,
    saveLocalGame,
    setLocalGameStudy,
    subscribeLocalGames,
} from "../lib/localGames";

/** 対局画面の対局を端末に残し、指しかけの対局を続きから始められるようにする。 */
export function usePlaySaves() {
    const [requestedId] = useState(readResumeRequest);
    const [autoResume, setAutoResume] = useState(requestedId !== null);
    const [resumable, setResumable] = useState<PlayRecord | null>(null);
    const [saved, setSaved] = useState(false);
    const claimRef = useRef<{ id: string; release: Promise<ReleaseLocalGame | null> } | null>(null);
    const lastRecordRef = useRef<PlayRecord | null>(null);

    const refresh = useEffectEvent(async () => {
        const game = (autoResume && requestedId && readLocalGame(requestedId)) || null;
        const candidate = game?.record.result === null ? game : latestUnfinishedGame();
        const playing = await localGamesInPlay();
        const free = candidate && !playing.has(candidate.record.id) ? candidate.record : null;
        setResumable(free);
        if (!free) setAutoResume(false);
    });
    useEffect(() => {
        clearResumeRequest();
        void refresh();
        const update = () => void refresh();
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
    useEffect(() => releaseClaim, []);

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
            autoResume: autoResume && resumable !== null,
            onChange: (record: PlayRecord) => {
                lastRecordRef.current = record;
                if (record.result === null) void claim(record.id);
                setSaved(saveLocalGame(record));
                if (record.result !== null) releaseClaim();
            },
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
                return latest?.result === null ? latest : null;
            },
        },
        /** 対局をやめて設定に戻った。指しかけとして、また続きを選べるようにする。 */
        onLeaveMatch: () => {
            setSaved(false);
            releaseClaim();
        },
        /** 終えた対局から研究ノートを作った。一覧から開くときに、同じノートを開く。 */
        onStudyCreated: (studyId: string) => {
            const record = lastRecordRef.current;
            if (record?.result) setLocalGameStudy(record.id, studyId);
        },
    };
}
