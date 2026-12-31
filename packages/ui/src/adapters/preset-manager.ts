import {
    comparePresetVersions,
    deleteUnusedNnue,
    encodeProgressCoefficients,
    findNnueMetaProblem,
    formatFileSize,
    generateNnueId,
    latestPresetMeta,
    NNUE_MAX_SIZE_BYTES,
    NNUE_PROGRESS_THROTTLE_MS,
    type NnueDownloadProgress,
    NnueError,
    type NnueMeta,
    type NnueStorage,
    PROGRESS_COEFFICIENTS_SIZE,
    type PresetConfig,
    type PresetManifest,
    type PresetStatus,
    type PresetWithStatus,
    requiresLayerStacks,
    validateLayerStacks,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { withWebLock } from "./web-lock";

/**
 * プリセットダウンロード進捗ハンドラー
 */
type PresetProgressHandler = (progress: NnueDownloadProgress) => void;

/**
 * プリセットマネージャーのオプション
 */
interface PresetManagerOptions {
    /** manifest.json の URL */
    manifestUrl: string;
    /** NNUE ストレージ */
    storage: NnueStorage;
}

/** manifest の取得をあきらめるまでの時間。応答が無いまま読み込み中の表示が続かないようにする。 */
export const PRESET_MANIFEST_TIMEOUT_MS = 15_000;

/**
 * 本体・進行度係数の読み込みで、この間データが 1 つも届かなければ通信が止まったとみなす。
 * 全体の時間で区切ると、遅い回線で進んでいるダウンロードまで打ち切ってしまう。
 */
const PRESET_DOWNLOAD_STALL_MS = 30_000;

/** 利用者が取り消したときに投げる。呼び出し側は `signal.aborted` で失敗と分ける。 */
function abortError(): DOMException {
    return new DOMException("ダウンロードを取り消しました", "AbortError");
}

/**
 * 外からの取り消しと、データが届かない時間の見張りをまとめた AbortSignal。
 * `touch` で見張りを延ばし、`pause` で止める（ハッシュの計算中は通信していない）。
 */
function createStallGuard(stallMs: number, outer?: AbortSignal) {
    const controller = new AbortController();
    let stalled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onOuterAbort = () => controller.abort(abortError());
    if (outer?.aborted) onOuterAbort();
    else outer?.addEventListener("abort", onOuterAbort, { once: true });
    const pause = () => {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
    };
    return {
        signal: controller.signal,
        get stalled() {
            return stalled;
        },
        touch() {
            pause();
            timer = setTimeout(() => {
                stalled = true;
                controller.abort(
                    new NnueError("NNUE_DOWNLOAD_STALLED", t("preset.download.stalledError")),
                );
            }, stallMs);
        },
        pause,
        dispose() {
            pause();
            outer?.removeEventListener("abort", onOuterAbort);
        },
    };
}

type StallGuard = ReturnType<typeof createStallGuard>;

/**
 * 止めた・止まったときに、届かない読み込みを待ち続けないよう、読み込みと中断を競わせる
 * （fetch の signal を見ない body でも抜けられる）。
 */
async function readChunk(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    guard: StallGuard,
): Promise<ReadableStreamReadResult<Uint8Array>> {
    const { signal } = guard;
    if (signal.aborted) throw signal.reason;
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
        const result = await Promise.race([reader.read(), aborted]);
        guard.touch();
        return result;
    } catch (error) {
        void reader.cancel().catch(() => {});
        throw error;
    } finally {
        if (onAbort) signal.removeEventListener("abort", onAbort);
    }
}

/** 中断の理由（取り消し・通信の停止）があればそれを、無ければ元の失敗を返す。 */
function abortReasonOr(guard: StallGuard, error: unknown): unknown {
    return guard.signal.aborted ? guard.signal.reason : error;
}

/**
 * manifest.json を取得
 */
export async function fetchPresetManifest(
    manifestUrl: string,
    timeoutMs: number = PRESET_MANIFEST_TIMEOUT_MS,
): Promise<PresetManifest> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(manifestUrl, { signal: controller.signal });
        if (!response.ok) {
            throw new NnueError(
                "NNUE_DOWNLOAD_FAILED",
                t("preset.download.manifestStatusError", { status: response.status }),
            );
        }
        const manifest = (await response.json()) as PresetManifest;
        const { updatedAt } = manifest;
        return {
            ...manifest,
            presets: manifest.presets.map((preset) => ({ ...preset, listedAt: updatedAt })),
        };
    } catch (error) {
        if (error instanceof NnueError) throw error;
        if (controller.signal.aborted) {
            throw new NnueError(
                "NNUE_DOWNLOAD_STALLED",
                t("preset.download.manifestStalledError"),
                error,
            );
        }
        throw new NnueError(
            "NNUE_DOWNLOAD_FAILED",
            t("preset.download.manifestNetworkError"),
            error,
        );
    } finally {
        clearTimeout(timer);
    }
}

/**
 * SHA-256 ハッシュを計算
 */
async function computeSha256(data: ArrayBuffer): Promise<string> {
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 配布 AI の保存と旧版の整理は、開いているタブの間でも 1 つずつ行う。 */
const presetLockName = (presetKey: string) => `shogi-nnue-preset:${presetKey}`;

/**
 * `kept` があれば要らないと分かる版を、エンジンが使っていなければ消す。新旧を決められない版は残す。
 * AI はもう使えるので、消せなくても失敗にしない（残った分は次の整理でまた消す）。
 */
async function removeReplacedVersions(
    kept: NnueMeta,
    others: readonly NnueMeta[],
    preset: PresetConfig,
    storage: NnueStorage,
): Promise<boolean> {
    const replaced = others.filter(
        (other) =>
            other.source === "preset" &&
            other.id !== kept.id &&
            (isSameVersion(other, preset) || (comparePresetVersions(kept, other) ?? 0) > 0),
    );
    for (const { id } of replaced) {
        try {
            await deleteUnusedNnue(globalThis.navigator?.locks, id, () => storage.delete(id));
        } catch (error) {
            console.warn("[nnue] 古い版を消せませんでした", { id, error });
        }
    }
    return replaced.length > 0;
}

/**
 * プリセットをダウンロード
 *
 * ダウンロード時の動作:
 * - recommendedFvScale が自動的に FV_SCALE として設定される
 * - 同じ presetKey の版のうち、これより古いと分かるものは保存の後で消す
 * - ダウンロードの間に別のタブが同じ版か新しい版を保存していれば、重ねて保存せずにそれを返す
 * - `signal` で取り消すと、保存する前なら何も残さずに AbortError で終わる
 * - `stallMs` の間データが届かなければ、NNUE_DOWNLOAD_STALLED で終わる
 */
export async function downloadPreset(
    preset: PresetConfig,
    storage: NnueStorage,
    onProgress?: PresetProgressHandler,
    { signal, stallMs = PRESET_DOWNLOAD_STALL_MS }: { signal?: AbortSignal; stallMs?: number } = {},
): Promise<NnueMeta> {
    signal?.throwIfAborted();
    const guard = createStallGuard(stallMs, signal);
    try {
        return await downloadPresetGuarded(preset, storage, guard, onProgress);
    } finally {
        guard.dispose();
    }
}

async function downloadPresetGuarded(
    preset: PresetConfig,
    storage: NnueStorage,
    guard: StallGuard,
    onProgress?: PresetProgressHandler,
): Promise<NnueMeta> {
    const totalSize = preset.size + (preset.progressCoefficients?.size ?? 0);

    // FV_SCALE チェック（型安全性のため）
    if (preset.recommendedFvScale === undefined) {
        throw new NnueError(
            "NNUE_DOWNLOAD_FAILED",
            t("preset.download.missingFvScaleError", { name: preset.displayName }),
        );
    }

    if (requiresLayerStacks(preset.format) && !preset.layerStacks) {
        throw new NnueError("NNUE_INVALID_FORMAT", t("preset.download.missingLayerStacksError"));
    }

    // サイズチェック（ダウンロード前）
    if (preset.size > NNUE_MAX_SIZE_BYTES) {
        throw new NnueError(
            "NNUE_SIZE_EXCEEDED",
            t("preset.download.fileTooLargeError", { limit: formatFileSize(NNUE_MAX_SIZE_BYTES) }),
        );
    }

    // 進捗通知: ダウンロード開始
    onProgress?.({
        targetKey: preset.presetKey,
        loaded: 0,
        total: totalSize,
        phase: "downloading",
    });

    // ダウンロード
    let response: Response;
    try {
        guard.touch();
        response = await fetch(preset.url, { signal: guard.signal });
        if (!response.ok) {
            throw new NnueError(
                "NNUE_DOWNLOAD_FAILED",
                t("preset.download.statusError", { status: response.status }),
            );
        }
    } catch (error) {
        if (guard.signal.aborted) throw guard.signal.reason;
        if (error instanceof NnueError) throw error;
        throw new NnueError("NNUE_DOWNLOAD_FAILED", t("preset.download.networkError"), error);
    }

    // Content-Length がある場合はサイズ検証（ただし Content-Encoding がない場合のみ）
    // CDN が gzip/transfer-encoding を使う場合、Content-Length は圧縮後のサイズになる可能性がある
    const contentLength = response.headers.get("Content-Length");
    const contentEncoding = response.headers.get("Content-Encoding");
    if (contentLength && !contentEncoding && Number(contentLength) !== preset.size) {
        throw new NnueError(
            "NNUE_SIZE_MISMATCH",
            t("preset.download.sizeMismatchError", {
                expected: preset.size,
                actual: contentLength,
            }),
        );
    }

    // 進捗付きダウンロード
    const reader = response.body?.getReader();
    if (!reader) {
        throw new NnueError("NNUE_DOWNLOAD_FAILED", t("preset.download.readBodyError"));
    }

    const chunks: Uint8Array[] = [];
    let loaded = 0;
    let lastProgressTime = 0;

    try {
        while (true) {
            const { done, value } = await readChunk(reader, guard);
            if (done) break;

            chunks.push(value);
            loaded += value.byteLength;

            // スロットリングされた進捗通知
            const now = Date.now();
            if (now - lastProgressTime >= NNUE_PROGRESS_THROTTLE_MS) {
                onProgress?.({
                    targetKey: preset.presetKey,
                    loaded,
                    total: totalSize,
                    phase: "downloading",
                });
                lastProgressTime = now;
            }
        }
    } catch (error) {
        throw abortReasonOr(guard, error);
    } finally {
        reader.releaseLock();
    }
    guard.pause();

    // ダウンロード完了後のサイズ検証
    if (loaded !== preset.size) {
        throw new NnueError(
            "NNUE_SIZE_MISMATCH",
            t("preset.download.sizeMismatchError", { expected: preset.size, actual: loaded }),
        );
    }

    // 進捗通知: 検証中
    onProgress?.({
        targetKey: preset.presetKey,
        loaded,
        total: totalSize,
        phase: "validating",
    });

    // チャンクを結合
    const data = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.byteLength;
    }

    // SHA-256 検証
    const hash = await computeSha256(data.buffer);
    if (hash !== preset.sha256) {
        throw new NnueError("NNUE_HASH_MISMATCH", t("preset.download.hashMismatchError"));
    }

    let layerStacks = preset.layerStacks;
    if (preset.progressCoefficients) {
        const coefficients = preset.progressCoefficients;
        if (
            coefficients.size !== PROGRESS_COEFFICIENTS_SIZE ||
            (layerStacks?.bucketMode !== "progresskpabs" &&
                layerStacks?.bucketMode !== "progresskpabsq16")
        ) {
            throw new NnueError("NNUE_INVALID_FORMAT", t("preset.download.progressConfigError"));
        }
        let coefficientResponse: Response;
        try {
            guard.touch();
            coefficientResponse = await fetch(coefficients.url, { signal: guard.signal });
        } catch (error) {
            if (guard.signal.aborted) throw guard.signal.reason;
            throw new NnueError(
                "NNUE_DOWNLOAD_FAILED",
                t("preset.download.progressDownloadError"),
                error,
            );
        }
        if (!coefficientResponse.ok)
            throw new NnueError("NNUE_DOWNLOAD_FAILED", t("preset.download.progressDownloadError"));
        const coefficientReader = coefficientResponse.body?.getReader();
        if (!coefficientReader)
            throw new NnueError("NNUE_DOWNLOAD_FAILED", t("preset.download.progressReadError"));
        const coefficientBytes = new Uint8Array(coefficients.size);
        let coefficientOffset = 0;
        try {
            while (true) {
                const { done, value } = await readChunk(coefficientReader, guard);
                if (done) break;
                if (coefficientOffset + value.length > coefficientBytes.length) {
                    await coefficientReader.cancel();
                    throw new NnueError(
                        "NNUE_SIZE_MISMATCH",
                        t("preset.download.progressTooLargeError"),
                    );
                }
                coefficientBytes.set(value, coefficientOffset);
                coefficientOffset += value.length;
                const now = Date.now();
                if (now - lastProgressTime >= NNUE_PROGRESS_THROTTLE_MS) {
                    onProgress?.({
                        targetKey: preset.presetKey,
                        loaded: loaded + coefficientOffset,
                        total: totalSize,
                        phase: "downloading",
                    });
                    lastProgressTime = now;
                }
            }
        } catch (error) {
            throw abortReasonOr(guard, error);
        } finally {
            coefficientReader.releaseLock();
        }
        guard.pause();
        if (coefficientOffset !== coefficients.size)
            throw new NnueError(
                "NNUE_SIZE_MISMATCH",
                t("preset.download.progressSizeMismatchError"),
            );
        const coefficientData = coefficientBytes.buffer;
        if (coefficientData.byteLength !== coefficients.size)
            throw new NnueError(
                "NNUE_SIZE_MISMATCH",
                t("preset.download.progressSizeMismatchError"),
            );
        if ((await computeSha256(coefficientData)) !== coefficients.sha256)
            throw new NnueError(
                "NNUE_HASH_MISMATCH",
                t("preset.download.progressHashMismatchError"),
            );
        layerStacks = {
            ...layerStacks,
            progressCoeffBase64: encodeProgressCoefficients(
                new Uint8Array(coefficientData),
                layerStacks.bucketMode,
            ),
        };
    }
    if (layerStacks) validateLayerStacks(layerStacks);

    // ID を生成
    const id = generateNnueId();

    // メタデータを作成
    const meta: NnueMeta = {
        id,
        displayName: preset.displayName,
        originalFileName: `${preset.presetKey}.nnue`,
        size: data.byteLength,
        contentHashSha256: hash,
        source: "preset",
        sourceUrl: preset.url,
        presetKey: preset.presetKey,
        createdAt: Date.now(),
        verified: false,
        license: preset.license,
        licenseUrl: preset.licenseUrl,
        releasedAt: preset.releasedAt,
        listedAt: preset.listedAt,
        format: preset.format
            ? {
                  architecture: preset.format.architecture ?? "unknown",
                  l1Dimension: preset.format.l1Dimension ?? 0,
                  l2Dimension: preset.format.l2Dimension ?? 0,
                  l3Dimension: preset.format.l3Dimension ?? 0,
                  activation: preset.format.activation ?? "unknown",
                  versionHeader: preset.format.versionHeader ?? "",
              }
            : undefined,
        fvScale: preset.recommendedFvScale,
        layerStacks,
        progressCoefficientsSha256: preset.progressCoefficients?.sha256,
    };

    const saveOnce = async (): Promise<NnueMeta> => {
        // 整理する相手は、自分が保存する前にあった版だけにする。保存した後で数えると、同時に保存した 2 つの
        // タブが互いの新しいファイルを旧版とみなし、両方とも消す。
        const oldMetas = await storage.listByPresetKey(preset.presetKey);
        const saved = findCurrentVersion(oldMetas, preset);
        if (saved) return saved;

        // 保存を始めたら取り消せない（途中で止めると古い版の削除と食い違う）。
        if (guard.signal.aborted) throw guard.signal.reason;
        onProgress?.({
            targetKey: preset.presetKey,
            loaded: totalSize,
            total: totalSize,
            phase: "saving",
        });

        // 先に新バージョンを保存し、成功してから旧バージョンを削除する
        await storage.save(id, data, meta);
        await removeReplacedVersions(meta, oldMetas, preset, storage);
        return meta;
    };
    return withWebLock(presetLockName(preset.presetKey), saveOnce, guard.signal);
}

/** 振り分けの係数が要る版で、係数が端末に無い（読めない）か */
function isMissingCoefficients({ layerStacks }: NnueMeta): boolean {
    return (
        (layerStacks?.bucketMode === "progresskpabs" ||
            layerStacks?.bucketMode === "progresskpabsq16") &&
        (layerStacks.progressBuckets ?? 0) > 1 &&
        !layerStacks.progressCoeffBase64
    );
}

/** 端末に保存した配布 AI が、配布中のものと同じか（同じ中身の利用者のファイルは、配布 AI とみなさない） */
function matchesPreset(meta: NnueMeta, preset: PresetConfig): boolean {
    return !isMissingCoefficients(meta) && isSameVersion(meta, preset);
}

/**
 * 端末の版のうち、ダウンロードし直さなくてよいもの。配布中のものと同じ版か、それより新しいと分かる版
 * （一覧を取ってから時間の経ったタブでは、端末の方が新しいことがある）。無ければ null
 */
function findCurrentVersion(metas: readonly NnueMeta[], preset: PresetConfig): NnueMeta | null {
    return latestPresetMeta(
        metas.filter(
            (meta) =>
                matchesPreset(meta, preset) ||
                ((comparePresetVersions(meta, preset) ?? 0) > 0 &&
                    !isMissingCoefficients(meta) &&
                    findNnueMetaProblem(meta) === null),
        ),
        preset.presetKey,
    );
}

/** 係数の本体が端末にあるかは問わずに、配布中のものと同じ版として保存したものか */
function isSameVersion(meta: NnueMeta, preset: PresetConfig): boolean {
    return (
        meta.source === "preset" &&
        meta.presetKey === preset.presetKey &&
        meta.contentHashSha256 === preset.sha256 &&
        meta.layerStacks?.bucketMode === preset.layerStacks?.bucketMode &&
        meta.layerStacks?.progressBuckets === preset.layerStacks?.progressBuckets &&
        (preset.progressCoefficients
            ? meta.progressCoefficientsSha256 === preset.progressCoefficients.sha256
            : isMissingCoefficients(meta) ||
              meta.layerStacks?.progressCoeffBase64 === preset.layerStacks?.progressCoeffBase64)
    );
}

/** 端末にある評価関数の一覧から、配布 AI の状態を求める */
export function getPresetStatus(
    preset: PresetConfig,
    metas: readonly NnueMeta[],
): { status: PresetStatus; localMetas: NnueMeta[] } {
    const localMetas = metas.filter((meta) => meta.presetKey === preset.presetKey);
    if (localMetas.length === 0) return { status: "not-downloaded", localMetas };
    // presetKey は同じでも、中身か設定が配布中のものと違えば更新がある
    return {
        status: findCurrentVersion(localMetas, preset) ? "latest" : "update-available",
        localMetas,
    };
}

/** 端末の版のうち、配布中のものと同じ版（同じものが 2 つあれば、対局に使う方） */
function findListedVersion(metas: readonly NnueMeta[], preset: PresetConfig): NnueMeta | null {
    return latestPresetMeta(
        metas.filter((meta) => matchesPreset(meta, preset)),
        preset.presetKey,
    );
}

/** 端末に記録した一覧より、今の一覧の方が後のものか */
function isListedLater(preset: PresetConfig, meta: NnueMeta): boolean {
    if (!preset.listedAt || Number.isNaN(Date.parse(preset.listedAt))) return false;
    return !meta.listedAt || Date.parse(preset.listedAt) > Date.parse(meta.listedAt);
}

function needsTidying(saved: readonly NnueMeta[], preset: PresetConfig): boolean {
    const metas = saved.filter((meta) => meta.presetKey === preset.presetKey);
    const current = findListedVersion(metas, preset);
    return current !== null && (metas.length > 1 || isListedLater(preset, current));
}

export function getAllPresetStatuses(
    manifest: PresetManifest,
    metas: readonly NnueMeta[],
): PresetWithStatus[] {
    return manifest.presets.map((config) => ({ config, ...getPresetStatus(config, metas) }));
}

/**
 * プリセットマネージャーを作成
 *
 * manifest 取得、ダウンロード、状態管理をまとめたオブジェクトを返す
 */
export function createPresetManager(options: PresetManagerOptions) {
    const { manifestUrl, storage } = options;

    let cachedManifest: PresetManifest | null = null;

    return {
        /**
         * manifest を取得（キャッシュあり）
         */
        async getManifest(forceRefresh = false): Promise<PresetManifest> {
            if (!cachedManifest || forceRefresh) {
                cachedManifest = await fetchPresetManifest(manifestUrl);
            }
            return cachedManifest;
        },

        /**
         * プリセットをダウンロード
         */
        async download(
            presetKey: string,
            signal?: AbortSignal,
            onProgress?: PresetProgressHandler,
        ): Promise<NnueMeta> {
            const manifest = await this.getManifest();
            const preset = manifest.presets.find((p) => p.presetKey === presetKey);
            if (!preset) {
                throw new NnueError(
                    "NNUE_NOT_FOUND",
                    t("preset.download.presetNotFoundError", { presetKey }),
                );
            }
            return downloadPreset(preset, storage, onProgress, { signal });
        },

        /** 端末に保存してある、配布中のものと同じか、それより新しい版。無ければ null */
        async findSaved(presetKey: string): Promise<NnueMeta | null> {
            const manifest = await this.getManifest();
            const preset = manifest.presets.find((p) => p.presetKey === presetKey);
            if (!preset) return null;
            const metas = await storage.listByPresetKey(presetKey);
            return findCurrentVersion(metas, preset);
        },

        /**
         * 前の整理で残った古い版（使っている途中だった・消すのに失敗した）を消す。配布中のものと同じ版には、
         * 今の一覧の日時を付ける（後の版と比べられるようにする）。端末の一覧を変えたら true
         */
        async tidy(): Promise<boolean> {
            const { presets } = await this.getManifest();
            const saved = await storage.listMeta();
            let changed = false;
            for (const preset of presets) {
                const key = preset.presetKey;
                if (!needsTidying(saved, preset)) continue;
                const tidied = await withWebLock(presetLockName(key), async () => {
                    const metas = await storage.listByPresetKey(key);
                    const current = findListedVersion(metas, preset);
                    if (!current) return false;
                    const { listedAt } = preset;
                    const dated = isListedLater(preset, current)
                        ? { ...current, listedAt }
                        : current;
                    if (dated !== current) await storage.updateMeta(current.id, { listedAt });
                    const removed = await removeReplacedVersions(dated, metas, preset, storage);
                    return removed || dated !== current;
                });
                changed ||= tidied;
            }
            return changed;
        },

        /**
         * キャッシュをクリア
         */
        clearCache(): void {
            cachedManifest = null;
        },
    };
}

export type PresetManager = ReturnType<typeof createPresetManager>;
