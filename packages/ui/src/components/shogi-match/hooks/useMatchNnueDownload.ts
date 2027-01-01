import {
    NnueError,
    type NnueSelection,
    type PresetConfig,
    type ResolvedNnue,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useEffect, useEffectEvent, useRef, useState } from "react";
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
    // 替えた AI が画面とエンジンの設定に行き渡ってから、待っている開始を続ける。
    const [replaced, setReplaced] = useState(false);
    const continueWithReplaced = useEffectEvent(() => finish(true));
    useEffect(() => {
        if (!replaced) return;
        setReplaced(false);
        continueWithReplaced();
    }, [replaced]);
    /** ダウンロードの要らない AI に替えて（`replace`）、待っている開始をそのまま続ける。 */
    const proceedWith = (replace: (presetKeys: string[]) => void) => {
        if (busyRef.current || !pending.current) return;
        replace(presets.map((preset) => preset.presetKey));
        setReplaced(true);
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
            // 端末を確かめる間に画面を離れたら、見えない所で通信や対局・解析を始めない。
            if (!mounted.current) return false;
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
            if (signal?.aborted || !mounted.current) return false;
            setMessage({
                text:
                    failure instanceof Error
                        ? failure.message
                        : t("match.nnueDownload.modelCheckError"),
                type: "error",
                aiUnavailable: true,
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
        setCompletedBytes(0);
        const controller = new AbortController();
        abortRef.current = controller;
        const shared = context.presetDownload;
        // いま待っているダウンロード。この対局で使わない AI のものなら、やめても止めずに続けさせる。
        let sharedKey: string | null = null;
        controller.signal.addEventListener("abort", () => {
            if (presets.some((preset) => preset.presetKey === sharedKey)) shared.cancel();
        });
        // 端末の読み取りは、止めたら待たずに打ち切る（保存と旧版の削除は downloadPreset が終えてから返るので、
        // ここで打ち切っても書きかけは残らない）。
        const unlessStopped = async <T>(work: Promise<T>): Promise<T> => {
            const result = await unlessAborted(work, controller.signal);
            if (result === ABORTED) throw new DOMException("aborted", "AbortError");
            return result;
        };
        // 読み取りの失敗などは取り直しても直らないので、未取得のときだけ取得へ進む。
        const isDownloaded = async (preset: PresetConfig): Promise<boolean> => {
            try {
                await unlessStopped(resolveNnue({ presetKey: preset.presetKey, nnueId: null }));
                return true;
            } catch (failure) {
                if (failure instanceof NnueError && failure.code === "NNUE_NOT_DOWNLOADED")
                    return false;
                throw failure;
            }
        };
        let verifying: Promise<void> | null = null;
        // 端末にそろった AI（前から有ったもの・今回保存したもの）。止めた・失敗したときも、確認には残りだけを出す。
        const saved = new Set<string>();
        const keepOnlyRemaining = () => {
            const remaining = presets.filter((preset) => !saved.has(preset.presetKey));
            // 全部保存しても、最後の確認が済むまでは「準備ができた」とは出さない（同じ AI のまま再試行する）。
            if (remaining.length > 0 && remaining.length < presets.length) setPresets(remaining);
        };
        try {
            let completed = 0;
            for (const preset of presets) {
                // 再試行時は、前の試行で保存まで完了したAIを再取得しない。
                while (!(await isDownloaded(preset))) {
                    // 画面を離れたら開始は取り消し済みなので、見えない所で新しいダウンロードを始めない。
                    if (!mounted.current) return;
                    // 別の画面で始めたダウンロードは、終わるのを待って引き継ぐ。
                    const running = shared.active();
                    if (running) {
                        sharedKey = running.presetKey;
                        await unlessStopped(running.done);
                        sharedKey = null;
                        continue;
                    }
                    // 承認したサイズ・ハッシュのファイルを取得する。
                    const started = shared.start(preset.presetKey, (signal, onProgress) =>
                        downloadPreset(preset, context.storage, onProgress, { signal }),
                    );
                    if (!started) continue;
                    sharedKey = preset.presetKey;
                    await started;
                    sharedKey = null;
                    track("nnue_download", { ai: preset.presetKey });
                    break;
                }
                saved.add(preset.presetKey);
                if (!mounted.current) return;
                completed += presetDownloadSize(preset);
                setCompletedBytes(completed);
            }
            verifying = (async () => {
                for (const preset of presets)
                    await resolveNnue({ presetKey: preset.presetKey, nnueId: null });
            })();
            await unlessStopped(verifying);
            if (mounted.current) finish(true);
        } catch (failure) {
            if (!mounted.current) return;
            keepOnlyRemaining();
            // 取り消したときは、ダウンロードするかの確認に戻す（失敗としては出さない）。
            if (controller.signal.aborted) {
                setCompletedBytes(0);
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
    // 求めた AI の進み具合だけを出す（別の画面で始めた、ほかの AI の終わりを待つ間は 0% のまま）。
    const running = context?.presetDownload.current;
    const progress =
        busy && running && presets.some((preset) => preset.presetKey === running.presetKey)
            ? running.progress
            : null;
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
        proceedWith,
        download,
        stop,
        ensureMatchNnue,
    };
}
