import type { NnueFormat, NnueMeta, NnueStorage } from "@shogi/app-core";
import { NnueError } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactNode } from "react";
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { type PresetDownloadTask, usePresetDownloadTask } from "./usePresetDownloadTask";

interface NnueHeaderValidationResult {
    format?: NnueFormat;
    isCompatible: boolean;
}

export type ValidateNnueHeader = (
    header: Uint8Array,
    fileSize: number,
) => Promise<NnueHeaderValidationResult>;

interface NnueContextValue {
    /** NNUE ストレージ実装 */
    storage: NnueStorage;
    /** NNUE メタデータ一覧（共有状態） */
    nnueList: NnueMeta[];
    /** 一覧読み込み中かどうか */
    isLoading: boolean;
    /** 直近のエラー */
    error: NnueError | null;
    /** 一覧を一度でも取り終えたか（失敗したときも含む） */
    hasSettledList: boolean;
    /** 一覧を再取得。`quiet` なら `isLoading` を立てない */
    refreshList: (options?: { quiet?: boolean }) => Promise<void>;
    /** ストレージ使用量 */
    storageUsage: { used: number; quota?: number } | null;
    /** エラーをクリア */
    clearError: () => void;
    /** NNUE ヘッダ検証（任意） */
    validateNnueHeader?: ValidateNnueHeader;
    /** 配布 AI のダウンロード（画面をまたいで 1 件だけ） */
    presetDownload: PresetDownloadTask;
}

const NnueContext = createContext<NnueContextValue | null>(null);

interface NnueProviderProps {
    /** NNUE ストレージ実装 */
    storage: NnueStorage;
    /** NNUE ヘッダ検証（任意） */
    validateNnueHeader?: ValidateNnueHeader;
    children: ReactNode;
}

/**
 * NNUE ストレージを提供する Provider
 *
 * Web と Desktop で異なる NnueStorage 実装を注入できる。
 * nnueList は Context レベルで共有され、全てのコンポーネントで同期される。
 *
 * @example
 * ```tsx
 * // Web (IndexedDB)
 * import { createIndexedDBNnueStorage } from "@shogi/engine-wasm";
 * const storage = await createIndexedDBNnueStorage();
 * <NnueProvider storage={storage}>...</NnueProvider>
 *
 * // Desktop (Tauri)
 * import { createTauriNnueStorage } from "@shogi/engine-tauri";
 * const storage = await createTauriNnueStorage();
 * <NnueProvider storage={storage}>...</NnueProvider>
 * ```
 */
export function NnueProvider({
    storage,
    validateNnueHeader,
    children,
}: NnueProviderProps): ReactNode {
    const [nnueList, setNnueList] = useState<NnueMeta[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<NnueError | null>(null);
    const [storageUsage, setStorageUsage] = useState<{ used: number; quota?: number } | null>(null);
    const [hasSettledList, setHasSettledList] = useState(false);
    const latestLoadRef = useRef<Promise<void>>(Promise.resolve());

    const loadList = async (isLatest: () => boolean): Promise<void> => {
        let result:
            | { list: NnueMeta[]; usage: { used: number; quota?: number } }
            | { error: NnueError };
        try {
            const [list, usage] = await Promise.all([storage.listMeta(), storage.getUsage()]);
            // 作成日時の新しい順
            list.sort((a, b) => b.createdAt - a.createdAt);
            result = { list, usage };
        } catch (e) {
            result = {
                error:
                    e instanceof NnueError
                        ? e
                        : new NnueError("NNUE_STORAGE_FAILED", t("nnue.storage.listError"), e),
            };
        }
        // 取り直しが重なったら、最後に始めたものの結果だけを使う（先に始めた古い一覧で上書きしない）。
        if (!isLatest()) return latestLoadRef.current;
        if ("error" in result) {
            setError(result.error);
        } else {
            setNnueList(result.list);
            setStorageUsage(result.usage);
            setError(null);
        }
        setIsLoading(false);
        setHasSettledList(true);
    };
    const refreshList = ({ quiet = false }: { quiet?: boolean } = {}): Promise<void> => {
        if (!quiet) setIsLoading(true);
        const load: Promise<void> = loadList(() => latestLoadRef.current === load);
        latestLoadRef.current = load;
        return load;
    };
    const presetDownload = usePresetDownloadTask(() => refreshList({ quiet: true }));

    const clearError = () => {
        setError(null);
    };

    // 初回マウント時に一覧を取得（storage 変更時も再取得）
    const refreshOnStorageChange = useEffectEvent((_storage: NnueStorage) => {
        setHasSettledList(false);
        void refreshList();
    });
    useEffect(() => {
        refreshOnStorageChange(storage);
    }, [storage]);

    return (
        <NnueContext.Provider
            value={{
                storage,
                nnueList,
                isLoading,
                error,
                hasSettledList,
                refreshList,
                storageUsage,
                clearError,
                validateNnueHeader,
                presetDownload,
            }}
        >
            {children}
        </NnueContext.Provider>
    );
}

/**
 * NnueContext を取得するフック（Optional版）
 *
 * NnueProvider の外で使用した場合は null を返す。
 */
export function useNnueContextOptional(): NnueContextValue | null {
    return useContext(NnueContext);
}
