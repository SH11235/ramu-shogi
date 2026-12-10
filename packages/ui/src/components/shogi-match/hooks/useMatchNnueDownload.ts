import {
    type NnueDownloadProgress,
    NnueError,
    type NnueSelection,
    type PresetConfig,
    type ResolvedNnue,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useEffect, useRef, useState } from "react";
import { createPresetManager, downloadPreset } from "../../../adapters/preset-manager";
import { useNnueContextOptional } from "../../../providers/NnueContext";
import { useUsageTracker } from "../../../providers/UsageContext";
import type { Message } from "../types";

export function presetDownloadSize(preset: PresetConfig): number {
    return preset.size + (preset.progressCoefficients?.size ?? 0);
}

const ABORTED = Symbol("aborted");

/** `signal` で打ち切られたら、`work` の完了を待たずに ABORTED で解決する（`work` の結果は捨てる）。 */
function unlessAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T | typeof ABORTED> {
    if (!signal) return work;
    if (signal.aborted) return Promise.resolve(ABORTED);
    return new Promise((resolve, reject) => {
        const onAbort = () => resolve(ABORTED);
        signal.addEventListener("abort", onAbort, { once: true });
        work.then(
            (value) => {
                signal.removeEventListener("abort", onAbort);
                resolve(value);
            },
            (failure: unknown) => {
                signal.removeEventListener("abort", onAbort);
                reject(failure);
            },
        );
    });
}

export function useMatchNnueDownload({
    manifestUrl,
    resolveNnue,
    setMessage,
    cancelReason = t("match.nnueDownload.matchCannotStart"),
    silentOnDecline = false,
}: {
    manifestUrl: string;
    resolveNnue: (selection: NnueSelection) => Promise<ResolvedNnue | null>;
    setMessage: (message: Message | null) => void;
    /** ダウンロードを断ったときに、知らせを出さない（自分でやめただけで、エラーではない画面） */
    silentOnDecline?: boolean;
    /** ダウンロードを断ったときの案内の結び（「〜が未ダウンロードのため、<ここ>。」）。 */
    cancelReason?: string;
}) {
    const track = useUsageTracker();
    const context = useNnueContextOptional();
    const [presets, setPresets] = useState<PresetConfig[]>([]);
    /** 確認を開いたときに求めた AI（途中で一部を保存しても、ダイアログの明細はこの並びで出す） */
    const [requested, setRequested] = useState<PresetConfig[]>([]);
    /** 求めた AI がすべて端末にそろった（ダウンロードせずに始められる） */
    const [ready, setReady] = useState(false);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState<NnueDownloadProgress | null>(null);
    const [completedBytes, setCompletedBytes] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const pending = useRef<((approved: boolean) => void) | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    /** ダウンロード中に開始そのものをやめた（止め終えたら確認へ戻さずに閉じる） */
    const closeAfterDownloadRef = useRef(false);
    const busyRef = useRef(false);
    /** ダウンロードの試行ごとに増やす（止めたあとに遅れて返った確認を、今の確認に反映しない） */
    const attemptRef = useRef(0);
    const checkingRef = useRef(false);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            pending.current?.(false);
            pending.current = null;
        };
    }, []);

    const finish = (approved: boolean) => {
        const resolve = pending.current;
        pending.current = null;
        setPresets([]);
        setRequested([]);
        setReady(false);
        resolve?.(approved);
    };
    const cancel = () => {
        if (busyRef.current) return;
        // 確認待ちでなければ、取り消すものが無い（主語の欠けた通知を出さない）。
        if (presets.length === 0) return;
        // そろっているなら未ダウンロードではない（始めずに閉じるだけ）。
        if (!silentOnDecline && !ready) {
            setMessage({
                text: t("match.nnueDownload.downloadDeclinedMessage", {
                    models: presets.map((preset) => preset.displayName).join("・"),
                    reason: cancelReason,
                }),
                type: "error",
            });
        }
        finish(false);
    };
    /**
     * 対局に要る評価関数がそろっているか確かめ、無ければダウンロードの承認を待つ。`signal` で開始をやめたら、
     * 確認や承認待ちの途中でも false で解決し、あとから確認が済んでもダイアログや知らせを出さない。
     */
    const ensureMatchNnue = async (
        selections: NnueSelection[],
        signal?: AbortSignal,
    ): Promise<boolean> => {
        if (checkingRef.current || signal?.aborted) return false;
        checkingRef.current = true;
        try {
            const missing = new Set<string>();
            for (const selection of selections) {
                try {
                    if ((await unlessAborted(resolveNnue(selection), signal)) === ABORTED) {
                        return false;
                    }
                } catch (failure) {
                    if (signal?.aborted) return false;
                    if (
                        failure instanceof NnueError &&
                        failure.code === "NNUE_NOT_DOWNLOADED" &&
                        selection.presetKey
                    )
                        missing.add(selection.presetKey);
                    else throw failure;
                }
            }
            if (missing.size === 0) return true;
            if (!context || !manifestUrl) throw new Error(t("match.nnueDownload.manifestError"));
            const manager = createPresetManager({ manifestUrl, storage: context.storage });
            const manifest = await unlessAborted(manager.getManifest(), signal);
            if (manifest === ABORTED) return false;
            const required = [...missing].map((key) => {
                const config = manifest.presets.find((preset) => preset.presetKey === key);
                if (!config) throw new Error(t("match.nnueDownload.modelNotFoundError"));
                return config;
            });
            if (!mounted.current || signal?.aborted) return false;
            setError(null);
            setProgress(null);
            setCompletedBytes(0);
            setMessage(null);
            setReady(false);
            return await new Promise<boolean>((resolve) => {
                pending.current = resolve;
                setPresets(required);
                setRequested(required);
                // 承認を待つ間に開始をやめたら、ダイアログを閉じる。ダウンロード中なら、それも止めてから閉じる。
                signal?.addEventListener(
                    "abort",
                    () => {
                        if (pending.current !== resolve) return;
                        if (!busyRef.current) {
                            finish(false);
                            return;
                        }
                        closeAfterDownloadRef.current = true;
                        abortRef.current?.abort();
                    },
                    { once: true },
                );
            });
        } catch (failure) {
            if (signal?.aborted) return false;
            setMessage({
                text:
                    failure instanceof Error
                        ? failure.message
                        : t("match.nnueDownload.modelCheckError"),
                type: "error",
            });
            return false;
        } finally {
            checkingRef.current = false;
        }
    };
    const download = async () => {
        if (busyRef.current || !context || !pending.current) return;
        busyRef.current = true;
        const attempt = ++attemptRef.current;
        const owner = pending.current;
        setBusy(true);
        // 準備完了の確認から始め直しても、確認が通るまでは準備ができたとは出さない。
        setReady(false);
        setError(null);
        setProgress(null);
        setCompletedBytes(0);
        const controller = new AbortController();
        abortRef.current = controller;
        // 端末の読み取り・一覧の更新は、止めたら待たずに打ち切る（保存と旧版の削除は downloadPreset が
        // 終えてから返るので、ここで打ち切っても書きかけは残らない）。
        const unlessStopped = async <T>(work: Promise<T>): Promise<T> => {
            const result = await unlessAborted(work, controller.signal);
            if (result === ABORTED) throw new DOMException("aborted", "AbortError");
            return result;
        };
        let verifying: Promise<void> | null = null;
        // 端末にそろった AI（前から有ったもの・今回保存したもの）。止めた・失敗したときも一覧に反映し、
        // 確認には残りだけを出す。
        const saved = new Set<string>();
        let savedAny = false;
        const keepOnlyRemaining = () => {
            const remaining = presets.filter((preset) => !saved.has(preset.presetKey));
            // 全部保存しても、最後の確認が済むまでは「準備ができた」とは出さない（同じ AI のまま再試行する）。
            if (remaining.length > 0 && remaining.length < presets.length) setPresets(remaining);
        };
        try {
            let completed = 0;
            for (const preset of presets) {
                // 再試行時は、前の試行で保存まで完了したAIを再取得しない。
                try {
                    await unlessStopped(resolveNnue({ presetKey: preset.presetKey, nnueId: null }));
                } catch (failure) {
                    // 読み取りの失敗などは取り直しても直らないので、未取得のときだけ取得する。
                    if (!(failure instanceof NnueError && failure.code === "NNUE_NOT_DOWNLOADED"))
                        throw failure;
                    // 承認したサイズ・ハッシュのファイルを取得する。
                    await downloadPreset(
                        preset,
                        context.storage,
                        (value) => {
                            if (mounted.current) setProgress(value);
                        },
                        { signal: controller.signal },
                    );
                    savedAny = true;
                    track("nnue_download", { ai: preset.presetKey });
                }
                saved.add(preset.presetKey);
                if (!mounted.current) return;
                completed += presetDownloadSize(preset);
                setProgress(null);
                setCompletedBytes(completed);
            }
            verifying = (async () => {
                await context.refreshList();
                for (const preset of presets)
                    await resolveNnue({ presetKey: preset.presetKey, nnueId: null });
            })();
            await unlessStopped(verifying);
            savedAny = false;
            if (mounted.current) finish(true);
        } catch (failure) {
            if (savedAny) void context.refreshList().catch(() => {});
            if (!mounted.current) return;
            keepOnlyRemaining();
            // 取り消したときは、ダウンロードするかの確認に戻す（失敗としては出さない）。
            if (controller.signal.aborted) {
                backToConfirm();
                // 最後の確認の途中で止めたなら、確認が遅れて通った時点で、ダウンロードの要らない確認にする
                // （始めはしない）。その間に別の試行や閉じる操作があれば反映しない。
                void verifying?.then(
                    () => {
                        if (
                            mounted.current &&
                            attemptRef.current === attempt &&
                            pending.current === owner &&
                            !busyRef.current &&
                            !closeAfterDownloadRef.current
                        )
                            setReady(true);
                    },
                    () => {},
                );
            } else {
                track("failure", { kind: "nnue_download" });
                setError(
                    failure instanceof Error
                        ? failure.message
                        : t("match.nnueDownload.downloadError"),
                );
            }
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
            busyRef.current = false;
            if (mounted.current) setBusy(false);
            // 対局・解析の開始そのものをやめたので、確認へは戻さずに閉じる。
            if (closeAfterDownloadRef.current) {
                closeAfterDownloadRef.current = false;
                if (mounted.current) finish(false);
            }
        }
    };
    const backToConfirm = () => {
        setProgress(null);
        setCompletedBytes(0);
    };
    /** 進めているダウンロードを取り消す。 */
    const stop = (): void => {
        abortRef.current?.abort();
    };
    return {
        presets,
        requested,
        ready,
        busy,
        progress,
        completedBytes,
        error,
        cancel,
        download,
        stop,
        ensureMatchNnue,
    };
}
