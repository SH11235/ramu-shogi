import type { LayerStacksConfig } from "@shogi/app-core";
import {
    generateNnueId,
    NNUE_HEADER_SIZE,
    NnueError,
    type NnueMeta,
    type NnueStorage,
    type NnueStorageCapabilities,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useState } from "react";
import { checkNnueHeader } from "../adapters/nnue-header-check";
import { withWebLock } from "../adapters/web-lock";
import { useNnueContextOptional } from "../providers/NnueContext";

/** 取り込んだ AI。同じ中身のファイルが既にあれば、何も変えずにその AI を返し、印を付ける。 */
type NnueImportResult = NnueMeta & { alreadyExists?: true };

/**
 * 取り込みは、開いているタブの間でも 1 つずつ行う。同じ中身のファイルがあるかを確かめてから保存するまでに
 * 別のタブが保存すると、同じ AI が 2 つ並ぶ。`work` では端末の読み書きだけを待つ。通信のような終わらない
 * ことのあるものを待つと、ほかの全部のタブの追加も終わらなくなる。
 */
const importInTurn = <T>(work: () => Promise<T>) => withWebLock("shogi-nnue-import", work);

/** 利用者が決める、AI の設定 */
export interface NnueSettings {
    displayName: string;
    fvScale: number;
    layerStacks: LayerStacksConfig | undefined;
}

interface UseNnueStorageReturn {
    /** NNUE メタデータ一覧 */
    nnueList: NnueMeta[];
    /** 一覧読み込み中かどうか */
    isLoading: boolean;
    /** 直近のエラー */
    error: NnueError | null;
    /** 一覧を再取得 */
    refreshList: () => Promise<void>;
    /** ファイルから NNUE をインポート（capabilities.supportsFileImport === true の場合） */
    importFromFile: (
        file: File,
        fvScale: number,
        displayName?: string,
        layerStacks?: LayerStacksConfig,
    ) => Promise<NnueImportResult>;
    /** Blob から NNUE をインポート */
    importFromBlob: (
        blob: Blob,
        originalFileName: string,
        fvScale: number,
        displayName?: string,
        layerStacks?: LayerStacksConfig,
    ) => Promise<NnueImportResult>;
    /** パスから NNUE をインポート（capabilities.supportsPathImport === true の場合） */
    importFromPath: (
        srcPath: string,
        fvScale: number,
        displayName?: string,
        layerStacks?: LayerStacksConfig,
    ) => Promise<NnueImportResult>;
    /** NNUE を削除 */
    deleteNnue: (id: string) => Promise<void>;
    /**
     * 利用者が変えた設定だけをまとめて保存する。渡さない項目は、ほかのタブで変えた値も含めてそのまま残る。
     * 失敗したら、どの項目も元のまま残る
     */
    updateSettings: (id: string, edited: Partial<NnueSettings>) => Promise<void>;
    /** エラーをクリア */
    clearError: () => void;
    /** ストレージ使用量 */
    storageUsage: { used: number; quota?: number } | null;
    /** ストレージの capability */
    capabilities: NnueStorageCapabilities | null;
    /**
     * 保存したファイルの中身を Blob で返す（ストリームで読めないストレージでは null）。
     * 数百 MB のファイルを JS の配列に丸ごと写さないよう、Blob のまま扱う。
     */
    loadBlob: ((id: string) => Promise<Blob>) | null;
}

/**
 * NNUE ストレージを操作するフック
 *
 * NnueProvider 経由で注入された NnueStorage を React 状態として管理する。
 * nnueList は Context レベルで共有され、全てのコンポーネントで同期される。
 * NnueProvider の外で使用すると、空の状態を返す。
 */
export function useNnueStorage(): UseNnueStorageReturn {
    const context = useNnueContextOptional();
    const storage = context?.storage ?? null;
    const capabilities = storage?.capabilities ?? null;
    const validateNnueHeader = context?.validateNnueHeader ?? null;

    // Context から共有状態を取得
    const nnueList = context?.nnueList ?? [];
    const contextIsLoading = context?.isLoading ?? false;
    const contextError = context?.error ?? null;
    const contextRefreshList = context?.refreshList;
    const storageUsage = context?.storageUsage ?? null;
    const contextClearError = context?.clearError;

    // ローカルの操作中状態（インポート・削除の進行中）
    const [isOperating, setIsOperating] = useState(false);
    const [localError, setLocalError] = useState<NnueError | null>(null);

    // isLoading は Context のローディング状態とローカルの操作状態を組み合わせ
    const isLoading = contextIsLoading || isOperating;

    // エラーはローカルエラーを優先、なければ Context のエラー
    const error = localError ?? contextError;

    const refreshList = async () => {
        if (contextRefreshList) {
            await contextRefreshList();
        }
    };

    const importFromBinary = async (
        data: Uint8Array,
        originalFileName: string,
        fvScale: number,
        displayName?: string,
        layerStacks?: LayerStacksConfig,
    ): Promise<NnueImportResult> => {
        if (!storage) {
            throw new NnueError(
                "NNUE_STORAGE_FAILED",
                t("nnue.storage.providerMissingError"),
                null,
            );
        }
        let format: NnueMeta["format"] | undefined;
        if (validateNnueHeader) {
            const header = data.subarray(0, Math.min(NNUE_HEADER_SIZE, data.byteLength));
            format = await checkNnueHeader(validateNnueHeader, header, data.byteLength);
        }

        // SHA-256 ハッシュを計算（data を直接渡してコピーを省略）
        // data は Blob.arrayBuffer() 由来で常に ArrayBuffer を持つため as キャストで型制約を満たす
        const hashBuffer = await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

        const save = async (): Promise<NnueImportResult> => {
            // 重複チェック
            const existing = await storage.listByContentHash(hash);
            if (existing.length > 0) {
                // 配布 AI と利用者のファイルが同じ中身で並ぶときは、設定を変えられる利用者の方を返す。
                const existingMeta =
                    existing.find((meta) => meta.source !== "preset") ?? existing[0];
                // 利用者が決めた値（FV_SCALE・振り分け方式・名前）は変えず、分かっていなかった形式だけを補う。
                if (
                    format &&
                    (!existingMeta.format ||
                        (format.embeddedRouting && !existingMeta.format.embeddedRouting))
                ) {
                    const updates: Partial<NnueMeta> = format.embeddedRouting
                        ? { format, layerStacks: undefined }
                        : { format };
                    await storage.updateMeta(existingMeta.id, updates);
                    return { ...existingMeta, ...updates, alreadyExists: true };
                }
                return { ...existingMeta, alreadyExists: true };
            }

            // ID を生成
            const id = generateNnueId();

            // メタデータを作成
            const meta: NnueMeta = {
                id,
                displayName: displayName ?? originalFileName.replace(/\.(nnue|bin)$/i, ""),
                originalFileName,
                size: data.byteLength,
                contentHashSha256: hash,
                source: "user-uploaded",
                createdAt: Date.now(),
                verified: false,
                format,
                fvScale,
                layerStacks: format?.embeddedRouting ? undefined : layerStacks,
            };

            // 保存
            await storage.save(id, data, meta);
            return meta;
        };
        const result = await importInTurn(save);
        // 順番を待つ間に別のタブが追加した AI も、一覧に出す。
        await refreshList();
        return result;
    };

    const importFromFile = async (
        file: File,
        fvScale: number,
        displayName?: string,
        layerStacks?: LayerStacksConfig,
    ): Promise<NnueImportResult> => {
        if (!storage) {
            throw new NnueError(
                "NNUE_STORAGE_FAILED",
                t("nnue.storage.providerMissingError"),
                null,
            );
        }
        if (!storage.capabilities.supportsFileImport) {
            throw new NnueError(
                "NNUE_STORAGE_FAILED",
                t("nnue.storage.fileImportUnsupportedError"),
                null,
            );
        }
        setIsOperating(true);
        setLocalError(null);
        try {
            const arrayBuffer = await file.arrayBuffer();
            return await importFromBinary(
                new Uint8Array(arrayBuffer),
                file.name,
                fvScale,
                displayName,
                layerStacks,
            );
        } catch (e) {
            const err =
                e instanceof NnueError
                    ? e
                    : new NnueError("NNUE_STORAGE_FAILED", t("nnue.storage.importError"), e);
            setLocalError(err);
            throw err;
        } finally {
            setIsOperating(false);
        }
    };

    const importFromBlob = async (
        blob: Blob,
        originalFileName: string,
        fvScale: number,
        displayName?: string,
        layerStacks?: LayerStacksConfig,
    ): Promise<NnueImportResult> => {
        if (!storage) {
            throw new NnueError(
                "NNUE_STORAGE_FAILED",
                t("nnue.storage.providerMissingError"),
                null,
            );
        }
        setIsOperating(true);
        setLocalError(null);
        try {
            const arrayBuffer = await blob.arrayBuffer();
            return await importFromBinary(
                new Uint8Array(arrayBuffer),
                originalFileName,
                fvScale,
                displayName,
                layerStacks,
            );
        } catch (e) {
            const err =
                e instanceof NnueError
                    ? e
                    : new NnueError("NNUE_STORAGE_FAILED", t("nnue.storage.importError"), e);
            setLocalError(err);
            throw err;
        } finally {
            setIsOperating(false);
        }
    };

    /** パスのファイルを取り込み、設定を付ける。 */
    const importPath = async (
        target: NnueStorage,
        load: (srcPath: string, displayName?: string) => Promise<NnueMeta>,
        srcPath: string,
        fvScale: number,
        displayName?: string,
        layerStacks?: LayerStacksConfig,
    ): Promise<NnueImportResult> => {
        const known = new Set((await target.listMeta()).map((meta) => meta.id));
        const meta = await load(srcPath, displayName);
        // 同じ中身のファイルがあると、保存先はその AI をそのまま返す。
        if (known.has(meta.id)) {
            const existing = { ...meta };
            // 振り分けが中に入っている形式では、手で決めた方式は使わない。
            if (meta.format?.embeddedRouting && meta.layerStacks) {
                await target.updateMeta(meta.id, { layerStacks: undefined });
                existing.layerStacks = undefined;
            }
            await refreshList();
            return { ...existing, alreadyExists: true };
        }
        const updates = meta.format?.embeddedRouting
            ? { fvScale, layerStacks: undefined }
            : layerStacks
              ? { fvScale, layerStacks }
              : { fvScale };
        try {
            await target.updateMeta(meta.id, updates);
        } catch (error) {
            // 設定の無い AI だけを残さない。選んだ元のファイルは別にあるので、もう一度追加できる。
            await target.delete(meta.id).catch(() => {});
            throw error;
        }
        await refreshList();
        return { ...meta, ...updates };
    };

    const importFromPath = async (
        srcPath: string,
        fvScale: number,
        displayName?: string,
        layerStacks?: LayerStacksConfig,
    ): Promise<NnueImportResult> => {
        if (!storage) {
            throw new NnueError(
                "NNUE_STORAGE_FAILED",
                t("nnue.storage.providerMissingError"),
                null,
            );
        }
        if (!storage.capabilities.supportsPathImport || !storage.importFromPath) {
            throw new NnueError(
                "NNUE_STORAGE_FAILED",
                t("nnue.storage.pathImportUnsupportedError"),
                null,
            );
        }
        setIsOperating(true);
        setLocalError(null);
        try {
            const { importFromPath: load } = storage;
            return await importInTurn(() =>
                importPath(storage, load, srcPath, fvScale, displayName, layerStacks),
            );
        } catch (e) {
            const err =
                e instanceof NnueError
                    ? e
                    : e === "NNUE_INCOMPATIBLE"
                      ? new NnueError(e, t("nnue.storage.unsupportedFormatError"))
                      : new NnueError("NNUE_STORAGE_FAILED", t("nnue.storage.importError"), e);
            setLocalError(err);
            throw err;
        } finally {
            setIsOperating(false);
        }
    };

    const deleteNnue = async (id: string) => {
        if (!storage) {
            throw new NnueError(
                "NNUE_STORAGE_FAILED",
                t("nnue.storage.providerMissingError"),
                null,
            );
        }
        setIsOperating(true);
        setLocalError(null);
        try {
            await storage.delete(id);
            await refreshList();
        } catch (e) {
            // 途中まで消えていることがあるので、残っているものを見せる。
            await refreshList();
            const err =
                e instanceof NnueError
                    ? e
                    : new NnueError("NNUE_DELETE_FAILED", t("nnue.storage.deleteError"), e);
            setLocalError(err);
            throw err;
        } finally {
            setIsOperating(false);
        }
    };

    const updateSettings = async (id: string, edited: Partial<NnueSettings>) => {
        if (!storage) {
            throw new NnueError(
                "NNUE_STORAGE_FAILED",
                t("nnue.storage.providerMissingError"),
                null,
            );
        }
        setLocalError(null);
        try {
            if (Object.keys(edited).length > 0) await storage.updateMeta(id, edited);
            await refreshList();
        } catch (e) {
            const err =
                e instanceof NnueError
                    ? e
                    : new NnueError("NNUE_STORAGE_FAILED", t("nnue.storage.settingsSaveError"), e);
            setLocalError(err);
            throw err;
        }
    };

    const clearError = () => {
        setLocalError(null);
        contextClearError?.();
    };

    return {
        nnueList,
        isLoading,
        error,
        refreshList,
        importFromFile,
        importFromBlob,
        importFromPath,
        deleteNnue,
        updateSettings,
        clearError,
        storageUsage,
        capabilities,
        loadBlob: storage?.loadStream
            ? async (id: string) => {
                  const stream = await storage.loadStream?.(id);
                  return new Response(stream).blob();
              }
            : null,
    };
}
