import {
    NNUE_HEADER_SIZE,
    type NnueDownloadProgress,
    NnueError,
    type NnueMeta,
    type PresetManifest,
    type PresetWithStatus,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
    createPresetManager,
    getAllPresetStatuses,
    type PresetManager,
} from "../adapters/preset-manager";
import { useNnueContextOptional } from "../providers/NnueContext";
import { useUsageTracker } from "../providers/UsageContext";

/** 評価関数の先頭の、形式を書いてある部分だけを読む。 */
async function readHeader(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
    const header = new Uint8Array(NNUE_HEADER_SIZE);
    const reader = stream.getReader();
    let length = 0;
    try {
        while (length < header.length) {
            const { done, value } = await reader.read();
            if (done) break;
            const part = value.subarray(0, header.length - length);
            header.set(part, length);
            length += part.length;
        }
    } finally {
        void reader.cancel().catch(() => {});
    }
    return header.subarray(0, length);
}

interface UsePresetManagerReturn {
    /** プリセット一覧（状態付き） */
    presets: PresetWithStatus[];
    /** manifest 読み込み中 */
    isLoading: boolean;
    /** ダウンロード中のプリセットキー */
    downloadingKey: string | null;
    /** ダウンロード進捗 */
    downloadProgress: NnueDownloadProgress | null;
    /** エラー */
    error: NnueError | null;
    /** manifest を再取得 */
    refresh: () => Promise<void>;
    /** プリセットをダウンロード（成功時は NnueMeta を返す） */
    download: (presetKey: string) => Promise<NnueMeta | undefined>;
    /** 進めているダウンロードを取り消す（取り消したときは error を出さず undefined で終わる） */
    cancelDownload: () => void;
    /** 最後に失敗したダウンロードのプリセットキー（error と組で、どの行の失敗かを示す） */
    failedKey: string | null;
    /** エラーをクリア */
    clearError: () => void;
    /** manifest URL が設定されているか */
    isConfigured: boolean;
    /** プリセット取得の試行済みフラグ */
    hasFetchedPresets: boolean;
    /** プリセット一覧の取得に成功したか（失敗・期限切れの空の一覧と区別する） */
    hasLoadedPresets: boolean;
}

interface UsePresetManagerOptions {
    /** manifest.json の URL */
    manifestUrl?: string;
    /** プリセット一覧を自動取得するか */
    autoFetch?: boolean;
    /** ダウンロード完了時のコールバック（ダウンロードした NnueMeta を受け取る） */
    onDownloadComplete?: (meta: NnueMeta) => void;
}

/**
 * プリセット NNUE 管理フック
 *
 * manifest.json からプリセット一覧を取得し、ダウンロード状態を管理する。
 * NnueProvider の外で使用すると、空の状態を返す。
 */
export function usePresetManager(options: UsePresetManagerOptions = {}): UsePresetManagerReturn {
    const track = useUsageTracker();
    const { manifestUrl, autoFetch = true, onDownloadComplete } = options;
    const context = useNnueContextOptional();
    const storage = context?.storage ?? null;
    const validateNnueHeader = context?.validateNnueHeader ?? null;

    const [manifest, setManifest] = useState<PresetManifest | null>(null);
    const [isFetching, setIsFetching] = useState(false);
    const [hasFetchedManifest, setHasFetchedManifest] = useState(false);
    /** 配布一覧の失敗と、始められなかった理由（ダウンロードの失敗は provider が持つ） */
    const [localError, setLocalError] = useState<NnueError | null>(null);
    const [manager, setManager] = useState<PresetManager | null>(null);
    const presetDownload = context?.presetDownload ?? null;
    // 端末の一覧が決まるまでは、どの配布 AI を「未ダウンロード」と言ってよいか分からない。
    const hasSettledList = context?.hasSettledList ?? false;
    const presets =
        manifest && context && hasSettledList
            ? getAllPresetStatuses(manifest, context.nnueList)
            : [];
    const error = localError ?? presetDownload?.failure?.error ?? null;

    const hasLoggedConfigRef = useRef(false);
    const hasLoggedErrorRef = useRef(false);

    const isConfigured = Boolean(manifestUrl && storage);

    useEffect(() => {
        if (isConfigured) return;
        if (hasLoggedConfigRef.current) return;
        hasLoggedConfigRef.current = true;
        console.warn("[nnue] presets not configured", {
            manifestUrl: manifestUrl ?? null,
            storage: Boolean(storage),
        });
    }, [isConfigured, manifestUrl, storage]);

    useEffect(() => {
        if (!manifestUrl || !storage) {
            setManager(null);
            return;
        }

        setManager(createPresetManager({ manifestUrl, storage }));
    }, [manifestUrl, storage]);

    // プリセット一覧を取得
    const refresh = async () => {
        if (!manager) return;
        setIsFetching(true);
        setLocalError(null);
        // 別のタブで変えた端末の一覧も拾う。
        void context?.refreshList({ quiet: true });
        try {
            const next = await manager.getManifest();
            setManifest(next);
            if (next.presets.length === 0) {
                console.warn("[nnue] preset list empty", { manifestUrl });
            }
        } catch (e) {
            const err =
                e instanceof NnueError
                    ? e
                    : new NnueError("NNUE_DOWNLOAD_FAILED", t("preset.manager.listError"), e);
            setLocalError(err);
        } finally {
            setIsFetching(false);
            setHasFetchedManifest(true);
        }
    };

    const refreshEvent = useEffectEvent(refresh);
    // 初回自動取得
    useEffect(() => {
        if (autoFetch && manager) {
            void refreshEvent();
        }
    }, [autoFetch, manager]);

    useEffect(() => {
        if (!error) return;
        if (hasLoggedErrorRef.current) return;
        hasLoggedErrorRef.current = true;
        console.warn("[nnue] preset fetch error", {
            code: error.code,
            message: error.message,
            manifestUrl: manifestUrl ?? null,
        });
    }, [error, manifestUrl]);

    /**
     * 保存した配布 AI の形式を、ファイルの見出しから確かめて書き足す。使えるかどうかには関わらないので、
     * ダウンロードの完了を待たせない（確かめる部品の読み込みは、終わらないことがある）。
     */
    const fillFormat = async (meta: NnueMeta) => {
        if (!storage?.loadStream || !validateNnueHeader) return;
        try {
            const header = await readHeader(await storage.loadStream(meta.id));
            const result = await validateNnueHeader(header, meta.size);
            if (!result.isCompatible || !result.format) return;
            await storage.updateMeta(meta.id, { format: result.format });
            await context?.refreshList({ quiet: true });
        } catch {
            // 検証失敗時はフォーマット情報を更新しない
        }
    };

    // プリセットをダウンロード
    const download = async (presetKey: string): Promise<NnueMeta | undefined> => {
        if (!manager || !storage || !presetDownload) {
            setLocalError(
                new NnueError("NNUE_STORAGE_FAILED", t("preset.manager.notInitializedError")),
            );
            return undefined;
        }

        let downloadSignal: AbortSignal | undefined;
        const work = async (
            signal: AbortSignal,
            onProgress: (progress: NnueDownloadProgress) => void,
        ): Promise<NnueMeta> => {
            downloadSignal = signal;
            const { presets: configs } = await manager.getManifest();
            const preset = configs.find((p) => p.presetKey === presetKey);
            const saved = await manager.findSaved(presetKey);
            if (saved) return saved;
            if (preset?.recommendedFvScale !== undefined) {
                const oldVersions = await storage.listByPresetKey(presetKey);
                const [newest] = [...oldVersions].sort((a, b) => b.createdAt - a.createdAt);
                if (newest?.fvScale !== undefined && newest.fvScale !== preset.recommendedFvScale) {
                    console.info(
                        `プリセット「${preset.displayName}」の推奨 FV_SCALE が更新されました: ${newest.fvScale} → ${preset.recommendedFvScale}`,
                    );
                }
            }
            const meta = await manager.download(presetKey, signal, onProgress);
            track("nnue_download", { ai: presetKey });
            return meta;
        };

        setLocalError(null);
        const started = presetDownload.start(presetKey, work);
        if (!started) {
            setLocalError(
                new NnueError(
                    "NNUE_DOWNLOAD_IN_PROGRESS",
                    t("preset.manager.downloadInProgressError"),
                ),
            );
            return undefined;
        }
        try {
            const meta = await started;
            void fillFormat(meta);
            onDownloadComplete?.(meta);
            // 確かめる間に取り消されたら、保存済みのファイルでも呼び出し元の処理（計測など）を始めない。
            return downloadSignal?.aborted ? undefined : meta;
        } catch {
            if (!downloadSignal?.aborted) track("failure", { kind: "nnue_download" });
            return undefined;
        }
    };

    const clearError = () => {
        setLocalError(null);
        presetDownload?.clearFailure();
    };

    return {
        presets,
        isLoading: isFetching || (manifest !== null && !hasSettledList),
        downloadingKey: presetDownload?.current?.presetKey ?? null,
        downloadProgress: presetDownload?.current?.progress ?? null,
        error,
        refresh,
        download,
        cancelDownload: () => presetDownload?.cancel(),
        failedKey: localError ? null : (presetDownload?.failure?.presetKey ?? null),
        clearError,
        isConfigured,
        hasFetchedPresets: hasFetchedManifest && hasSettledList,
        hasLoadedPresets: manifest !== null && hasSettledList,
    };
}

/**
 * プリセット設定からダウンロード済みの NnueMeta を取得するヘルパー
 */
export function getDownloadedMeta(preset: PresetWithStatus): {
    meta: import("@shogi/app-core").NnueMeta | null;
    isLatest: boolean;
} {
    if (preset.localMetas.length === 0) {
        return { meta: null, isLatest: false };
    }

    // 最新のハッシュと一致するものを優先
    const latestMeta = preset.localMetas.find((m) => m.contentHashSha256 === preset.config.sha256);
    if (latestMeta) {
        return { meta: latestMeta, isLatest: true };
    }

    // なければ最新の作成日時のものを返す
    const sorted = [...preset.localMetas].sort((a, b) => b.createdAt - a.createdAt);
    return { meta: sorted[0], isLatest: false };
}
