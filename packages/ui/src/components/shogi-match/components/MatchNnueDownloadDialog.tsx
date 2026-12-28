import { formatFileSize } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "../../dialog";
import { presetDownloadSize, type useMatchNnueDownload } from "../hooks/useMatchNnueDownload";

/** ダウンロードの目的ごとの文言。既定は対局の開始。 */
const PURPOSE_TEXT = {
    match: {
        retry: "common.retryButton",
        action: "match.nnueDownload.downloadAndPlayButton",
        ready: "match.nnueDownload.playReadyMessage",
        readyAction: "match.setup.startButton",
    },
    analysis: {
        retry: "common.retryButton",
        action: "match.nnueDownload.downloadAndAnalyzeButton",
        ready: "match.nnueDownload.analysisReadyMessage",
        readyAction: "match.batchAnalysis.startButton",
    },
    consider: {
        retry: "bookPage.open.retry",
        action: "match.nnueDownload.downloadAndConsiderButton",
        ready: "match.nnueDownload.considerReadyMessage",
        readyAction: "match.nnueDownload.considerButton",
    },
    speed: {
        retry: "common.retryButton",
        action: "match.nnueDownload.downloadAndBenchmarkButton",
        ready: "match.nnueDownload.benchmarkReadyMessage",
        readyAction: "match.nnueDownload.benchmarkButton",
    },
} as const;

/**
 * 候補の文言を同じ場所に重ね、`shown` の文言だけを見せる。いちばん大きい文言の大きさを確保するので、
 * 文言が入れ替わっても折り返しの段数や幅が変わらず、まわりのボタンが動かない。
 */
function StableText<K extends string>({
    options,
    shown,
    className,
}: {
    options: Record<K, ReactNode>;
    shown: NoInfer<K>;
    className?: string;
}): ReactElement {
    return (
        <span className={cn("grid", className)}>
            {(Object.keys(options) as K[])
                // 見せる文言と同じ文言は、重ねても大きさが変わらないので出さない。
                .filter((key) => key === shown || options[key] !== options[shown])
                .map((key) => (
                    <span
                        key={key}
                        aria-hidden={key !== shown}
                        className={cn("col-start-1 row-start-1", key !== shown && "invisible")}
                    >
                        {options[key]}
                    </span>
                ))}
        </span>
    );
}

export function MatchNnueDownloadDialog({
    state,
    purpose = "match",
    alternative,
    hold = false,
}: {
    state: Pick<
        ReturnType<typeof useMatchNnueDownload>,
        | "presets"
        | "busy"
        | "progress"
        | "completedBytes"
        | "error"
        | "cancel"
        | "download"
        | "stop"
    > &
        Partial<Pick<ReturnType<typeof useMatchNnueDownload>, "requested" | "ready">>;
    /** 何のためのダウンロードか（文言だけが変わる）。 */
    purpose?: keyof typeof PURPOSE_TEXT;
    /**
     * ダウンロードせずに進める別の道（研究ノートの「簡易 AI で解析する」）。
     * 指定したときだけ、その選択肢を出す。
     */
    alternative?: { label: string; onSelect: () => void };
    /** 別の確認を開いている間は出さずに待たせる（後から開いてフォーカスを奪わない） */
    hold?: boolean;
}): ReactElement {
    const text = PURPOSE_TEXT[purpose];
    const { cancel, download, stop } = state;
    const open = state.presets.length > 0 && !hold;
    // 閉じるアニメーションの間も、空の内容（名前なし・0 MB・0%）ではなく閉じる直前の内容を出す。
    const view = {
        presets: state.presets,
        requested: state.requested ?? state.presets,
        ready: state.ready ?? false,
        busy: state.busy,
        progress: state.progress,
        completedBytes: state.completedBytes,
        error: state.error,
    };
    const [lastShown, setLastShown] = useState(view);
    if (open && (Object.keys(view) as (keyof typeof view)[]).some((k) => view[k] !== lastShown[k]))
        setLastShown(view);
    const { presets, requested, ready, busy, progress, completedBytes, error } = open
        ? view
        : lastShown;
    const total = presets.reduce((sum, preset) => sum + presetDownloadSize(preset), 0);
    const loaded = Math.min(total, completedBytes + (progress?.loaded ?? 0));
    const percent = total > 0 ? Math.floor((loaded / total) * 100) : 0;
    const names = presets.map((preset) => preset.displayName).join("・");
    const requestedNames = requested.map((preset) => preset.displayName).join("・");
    const requestedTotal = requested.reduce((sum, preset) => sum + presetDownloadSize(preset), 0);
    const remainingKeys = new Set(presets.map((preset) => preset.presetKey));
    // 見出し・説明・明細・ボタンは、すべてこの段階から決める（失敗の知らせと準備完了の見出しが並ばない）。
    const stage = busy ? "busy" : error ? "error" : ready ? "ready" : "confirm";
    const confirmTitle = (names: string) =>
        purpose === "consider"
            ? t("bookPage.evaluator.title")
            : t("match.nnueDownload.confirmTitle", { names });
    const description = (bytes: number, names: string) => {
        const size = formatFileSize(bytes);
        switch (purpose) {
            case "match":
                return t("match.nnueDownload.playDownloadDescription", { size });
            case "analysis":
                return t("match.nnueDownload.analysisDownloadDescription", { size });
            case "consider":
                return t("match.nnueDownload.considerDownloadDescription", { size, names });
            case "speed":
                return t("match.nnueDownload.benchmarkDownloadDescription", { size });
        }
    };
    const saving = progress?.phase === "saving";

    // 押したボタンが押せなくなる・入れ替わるとフォーカスが外れるので、次に押すボタンへ移す。
    const primaryRef = useRef<HTMLButtonElement>(null);
    const stopRef = useRef<HTMLButtonElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    const statusRef = useRef<HTMLDivElement>(null);
    // 本文がスクロールする大きさ（文字を大きくした端末）でも、進み具合と失敗の知らせが見える位置に出す。
    useEffect(() => {
        const body = bodyRef.current;
        const status = statusRef.current;
        if (!open || !body || !status) return;
        body.scrollTop = 0;
        if (busy || error)
            body.scrollTop = Math.max(
                0,
                status.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom,
            );
    }, [open, busy, error]);
    /** ここで大きさを見せてから始めた。続けて 2 度押したときに、「やめる」が同じ所に来ないようにする。 */
    const [confirmed, setConfirmed] = useState(false);
    if (!open && confirmed) setConfirmed(false);
    const wasBusy = useRef(busy);
    useEffect(() => {
        if (!open || wasBusy.current === busy) return;
        wasBusy.current = busy;
        (busy ? stopRef : primaryRef).current?.focus();
    }, [open, busy]);

    return (
        <Dialog
            open={open}
            onOpenChange={(open) => {
                if (!open && !busy) cancel();
            }}
        >
            <DialogContent
                className="flex w-[min(440px,calc(100%-24px))] flex-col"
                hasDescription
                onEscapeKeyDown={(event) => {
                    if (busy) event.preventDefault();
                }}
                onInteractOutside={(event) => {
                    if (busy) event.preventDefault();
                }}
            >
                <div className="flex min-h-0 flex-1 flex-col gap-5">
                    <div
                        ref={bodyRef}
                        data-testid="nnue-download-body"
                        className="flex min-h-0 shrink flex-col gap-5 overflow-y-auto px-1"
                    >
                        <DialogHeader>
                            {/* 見出しと説明は、求めた AI すべての名前・大きさの文言の高さも確保する
                            （一部を保存して残りが減っても、ボタンが動かない）。 */}
                            <DialogTitle>
                                <StableText
                                    shown={stage === "error" ? "confirm" : stage}
                                    options={{
                                        confirm: confirmTitle(names),
                                        requested: confirmTitle(requestedNames),
                                        busy: t("match.nnueDownload.downloadingTitle"),
                                        ready: t("match.nnueDownload.readyTitle"),
                                    }}
                                />
                            </DialogTitle>
                            {/* 進み具合と失敗の知らせは説明と同じ場所に重ねる。説明は見えない間も高さを残すので、
                                始めてもダイアログの高さとボタンの位置が変わらない。 */}
                            <div className="grid min-h-12 pt-2">
                                <DialogDescription
                                    className={cn(
                                        "col-start-1 row-start-1",
                                        (busy || error) && "invisible",
                                    )}
                                >
                                    <StableText
                                        shown={stage === "ready" ? "ready" : "confirm"}
                                        options={{
                                            confirm: description(total, names),
                                            requested: description(requestedTotal, requestedNames),
                                            ready: t(text.ready),
                                        }}
                                    />
                                </DialogDescription>
                                <div
                                    ref={statusRef}
                                    className="col-start-1 row-start-1 self-start text-sm"
                                    aria-live="polite"
                                >
                                    {busy ? (
                                        <div className="flex flex-col gap-2 pt-1 text-left text-wafuu-sumi-light">
                                            <progress
                                                aria-label={t("match.nnueDownload.progressLabel")}
                                                value={loaded}
                                                max={total || 1}
                                                className="h-2 w-full overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-wafuu-shu [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-wafuu-shu"
                                            />
                                            <p className="tabular-nums">
                                                {progress?.phase === "validating"
                                                    ? t("match.nnueDownload.checkingMessage")
                                                    : saving
                                                      ? t("match.nnueDownload.savingMessage")
                                                      : `${percent}% · ${formatFileSize(loaded)} / ${formatFileSize(total)}`}
                                            </p>
                                        </div>
                                    ) : (
                                        error && (
                                            <p role="alert" className="text-destructive">
                                                {error}
                                            </p>
                                        )
                                    )}
                                </div>
                            </div>
                        </DialogHeader>
                        {/* 明細は求めた AI の並びのまま出し、保存した AI は「保存済み」にする（行が消えない）。 */}
                        {requested.length > 1 && (
                            <ul className="flex flex-col gap-2 text-sm">
                                {requested.map((preset) => (
                                    <li
                                        key={preset.presetKey}
                                        className="flex justify-between gap-4"
                                    >
                                        <span>{preset.displayName}</span>
                                        <span>
                                            {stage === "ready" ||
                                            !remainingKeys.has(preset.presetKey)
                                                ? t("match.nnueDownload.cachedStatus")
                                                : formatFileSize(presetDownloadSize(preset))}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                    {/* ボタンはどの状態でも同じ 2 つの枠に置き、どの文言でも同じ幅にする
                        （狭い幅で段の数が、横並びで位置が変わらないように）。 */}
                    <DialogFooter>
                        {busy ? (
                            // 保存中は押せないが、無効にはしない（無効にするとフォーカスが外れ、
                            // 次の AI の取得で再び押せるようになってもフォーカスが戻らない）。
                            <Button
                                ref={stopRef}
                                variant="outline"
                                aria-disabled={saving}
                                className="h-auto min-h-10 whitespace-normal aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                                onClick={() => {
                                    if (!saving) stop();
                                }}
                            >
                                <StableText
                                    className="place-items-center"
                                    shown="stop"
                                    options={{
                                        cancel: t("common.dismissButton"),
                                        stop: t("match.nnueDownload.cancelDownloadButton"),
                                    }}
                                />
                            </Button>
                        ) : (
                            <Button
                                variant="outline"
                                className="h-auto min-h-10 whitespace-normal"
                                onClick={cancel}
                            >
                                <StableText
                                    className="place-items-center"
                                    shown="cancel"
                                    options={{
                                        cancel: t("common.dismissButton"),
                                        stop: t("match.nnueDownload.cancelDownloadButton"),
                                    }}
                                />
                            </Button>
                        )}
                        <Button
                            ref={primaryRef}
                            className={cn(
                                "h-auto min-h-10 whitespace-normal",
                                // 題と進みの棒が同じことを言っている。
                                purpose === "consider" &&
                                    busy &&
                                    (confirmed ? "invisible" : "hidden"),
                            )}
                            onClick={() => {
                                setConfirmed(true);
                                void download();
                            }}
                            disabled={busy}
                        >
                            <StableText
                                className="place-items-center"
                                shown={stage}
                                options={{
                                    confirm: t(text.action),
                                    busy: t("match.nnueDownload.downloadingButton"),
                                    error: t(text.retry),
                                    ready: t(text.readyAction),
                                }}
                            />
                        </Button>
                    </DialogFooter>
                    {/* ダウンロード中も枠を残す（消すとダイアログの高さが変わり、やめるボタンが動く）。 */}
                    {alternative && (
                        <button
                            type="button"
                            onClick={alternative.onSelect}
                            disabled={busy}
                            className="self-center rounded-sm disabled:invisible text-sm text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {alternative.label}
                        </button>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
