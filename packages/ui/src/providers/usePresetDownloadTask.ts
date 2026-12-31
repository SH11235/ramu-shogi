import { type NnueDownloadProgress, NnueError, type NnueMeta } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useRef, useState } from "react";

type PresetDownloadWork = (
    signal: AbortSignal,
    onProgress: (progress: NnueDownloadProgress) => void,
) => Promise<NnueMeta>;

export interface PresetDownloadTask {
    /** 進めている配布 AI のダウンロード（どの画面で始めたものでも） */
    current: { presetKey: string; progress: NnueDownloadProgress | null } | null;
    /** 最後に失敗したダウンロード。次に始めるか消すまで残す */
    failure: { presetKey: string; error: NnueError } | null;
    /**
     * ダウンロードを始める。端末の AI の一覧を取り直すところまで終えてから解決し、失敗と取り消しは reject する。
     * 別のダウンロードが進んでいれば、始めずに null を返す。
     */
    start: (presetKey: string, work: PresetDownloadWork) => Promise<NnueMeta> | null;
    /** いま進めているもの（`current` と違い、描画を待たずに読める）。`done` は成否によらず解決する。 */
    active: () => { presetKey: string; done: Promise<void> } | null;
    cancel: () => void;
    clearFailure: () => void;
}

/**
 * 配布 AI のダウンロードを 1 件だけ持つ。画面を離れても続くので、進み具合と取り消しは画面ではなく
 * NnueProvider に置き、戻った画面や別の画面から同じものを見せる。
 */
export function usePresetDownloadTask(refreshList: () => Promise<void>): PresetDownloadTask {
    const [current, setCurrent] = useState<PresetDownloadTask["current"]>(null);
    const [failure, setFailure] = useState<PresetDownloadTask["failure"]>(null);
    const activeRef = useRef<{
        presetKey: string;
        controller: AbortController;
        done: Promise<void>;
    } | null>(null);

    const run = async (presetKey: string, work: PresetDownloadWork, signal: AbortSignal) => {
        setFailure(null);
        setCurrent({ presetKey, progress: null });
        try {
            const meta = await work(signal, (progress) => setCurrent({ presetKey, progress }));
            // 進行中の表示を消す前に一覧へ入れる（「ダウンロード」に一度戻って見えないように）。
            await refreshList();
            return meta;
        } catch (error) {
            if (!signal.aborted) {
                setFailure({
                    presetKey,
                    error:
                        error instanceof NnueError
                            ? error
                            : new NnueError(
                                  "NNUE_DOWNLOAD_FAILED",
                                  t("preset.manager.downloadError"),
                                  error,
                              ),
                });
            }
            throw error;
        } finally {
            activeRef.current = null;
            setCurrent(null);
        }
    };

    return {
        current,
        failure,
        start: (presetKey, work) => {
            if (activeRef.current) return null;
            const controller = new AbortController();
            const active = { presetKey, controller, done: Promise.resolve() };
            activeRef.current = active;
            const result = run(presetKey, work, controller.signal);
            active.done = result.then(
                () => {},
                () => {},
            );
            return result;
        },
        active: () => activeRef.current,
        cancel: () => activeRef.current?.controller.abort(),
        clearFailure: () => setFailure(null),
    };
}
