import {
    formatFileSize,
    type NnueDownloadProgress,
    type NnueError,
    type PresetWithStatus,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { type ReactElement, type ReactNode, useState } from "react";
import { Button } from "../button";
import { getNnueErrorMessage } from "../nnue/nnueErrorMessage";
import { Progress } from "../progress";
import { formatLabel } from "./formatLabel";
import { presetText } from "./presetText";

const FAILURE_NOTICES = {
    stalled: { label: "nnue.library.stalledLabel", guide: "nnue.library.retryNetworkHint" },
    storageFull: {
        label: "nnue.library.quotaExceededLabel",
        guide: "nnue.library.freeSpaceHint",
    },
    storageFailed: {
        label: "nnue.library.storageFailureLabel",
        guide: "nnue.library.freeSpaceHint",
    },
    unverified: {
        label: "nnue.library.verificationFailureLabel",
        guide: "nnue.library.retryLaterHint",
    },
    other: { label: "nnue.library.downloadFailureLabel", guide: "nnue.library.retryNetworkHint" },
} as const;

const FAILURE_NOTICES_LIST = Object.values(FAILURE_NOTICES);

/** 主ボタンに出しうる文。見えないまま重ねて、いちばん大きいものの大きさを取る。 */
const PRIMARY_LABELS: readonly SimpleMessageId[] = [
    "nnue.library.downloadButton",
    "nnue.library.refreshButton",
    "common.cancelButton",
    "common.retryButton",
    "nnue.library.savedLabel",
    "nnue.library.deletingMessage",
];

/** 行に出すダウンロードの失敗。対処の違う失敗を短い言葉で分け、対処を案内する。 */
function downloadFailureNotice(failure: NnueError): {
    label: SimpleMessageId;
    guide: SimpleMessageId;
} {
    switch (failure.code) {
        case "NNUE_DOWNLOAD_STALLED":
            return FAILURE_NOTICES.stalled;
        case "NNUE_STORAGE_FULL":
            return FAILURE_NOTICES.storageFull;
        case "NNUE_HASH_MISMATCH":
        case "NNUE_SIZE_MISMATCH":
            return FAILURE_NOTICES.unverified;
        case "NNUE_STORAGE_FAILED":
            return FAILURE_NOTICES.storageFailed;
        default:
            return FAILURE_NOTICES.other;
    }
}

const ICON_CLASS =
    "col-start-1 row-start-1 h-9 w-9 rounded-full border border-border @min-[440px]/row:row-span-2 @min-[440px]/row:h-11 @min-[440px]/row:w-11";

/**
 * 配布 AI の 1 行。広い行（440px 以上）は説明の下に計測の段を置き、狭い行は、保存した後だけ説明と同じ場所に
 * 計測の段を重ねる。どの段も、出しうる文のうち最も大きいものを見えないまま重ねて高さを取っておくので、
 * ダウンロードの前・途中・後・失敗で行の高さとボタンの位置が変わらない。
 */
export function PresetRow({
    preset,
    fallbackIconUrl,
    progress,
    disabled,
    locked,
    lockedReasonId,
    speedLine,
    isDeleting,
    failure,
    onDownload,
    onStop,
    onDelete,
}: {
    preset: PresetWithStatus;
    fallbackIconUrl?: string;
    progress: NnueDownloadProgress | null;
    disabled: boolean;
    /** 対局中など、端末の AI を消せないとき */
    locked: boolean;
    /** 消せない理由を出している要素 */
    lockedReasonId?: string;
    speedLine: ReactNode;
    isDeleting: boolean;
    /** この AI のダウンロードの失敗（通信が止まった・切れた・確かめられなかった） */
    failure: NnueError | null;
    onDownload: () => void;
    onStop: () => void;
    /** `opener` は押したボタン（確認を閉じたら戻す） */
    onDelete: (opener: HTMLElement) => void;
}): ReactElement {
    const { config, status } = preset;
    const text = presetText(config);
    const iconUrl = config.iconUrl ?? fallbackIconUrl;
    const downloadSize = config.size + (config.progressCoefficients?.size ?? 0);
    const percent =
        progress && progress.total > 0 ? Math.round((progress.loaded / progress.total) * 100) : 0;
    const downloading = progress !== null;
    const saving = progress?.phase === "saving";
    const notice = failure && !downloading ? downloadFailureNotice(failure) : null;
    const removable = preset.localMetas.length > 0 && !downloading;
    const done = !downloading && status === "latest";
    // この行の取得が終わったときだけ、保存できたことを読み上げる（開いた時点で保存済みの行では読まない）。
    const [finishedHere, setFinishedHere] = useState(false);
    const [wasDownloading, setWasDownloading] = useState(downloading);
    if (wasDownloading !== downloading) {
        setWasDownloading(downloading);
        setFinishedHere(!downloading);
    }
    const announceSaved = finishedHere && done;
    const primaryLabel: SimpleMessageId = done
        ? isDeleting
            ? "nnue.library.deletingMessage"
            : "nnue.library.savedLabel"
        : downloading
          ? "common.cancelButton"
          : notice
            ? "common.retryButton"
            : status === "update-available"
              ? "nnue.library.refreshButton"
              : "nnue.library.downloadButton";
    return (
        <li data-nnue-row={config.presetKey} className="@container/row border-b border-border py-2">
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 @min-[440px]/row:gap-x-3">
                {iconUrl ? (
                    <img
                        src={iconUrl}
                        // 配布 AI の画像は別オリジン。COEP（require-corp）の画面でも読めるよう CORS で取る。
                        crossOrigin={config.iconUrl ? "anonymous" : undefined}
                        alt=""
                        className={cn(ICON_CLASS, "object-cover")}
                    />
                ) : (
                    <span
                        aria-hidden
                        className={cn(
                            ICON_CLASS,
                            "grid place-items-center bg-secondary text-sm text-wafuu-sumi-light",
                        )}
                    >
                        {config.displayName.slice(0, 1)}
                    </span>
                )}
                <h3
                    title={config.displayName}
                    className="col-start-2 row-start-1 truncate text-base font-medium leading-6 text-wafuu-sumi"
                >
                    {config.displayName}
                </h3>
                <p className="col-span-3 col-start-1 row-start-2 truncate text-xs text-wafuu-sumi-light @min-[440px]/row:col-span-1 @min-[440px]/row:col-start-2">
                    {[text.usageLabel, formatLabel(config.format), formatFileSize(downloadSize)]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
                <div
                    data-testid="preset-row-status"
                    className="col-start-3 row-start-1 flex items-center gap-1 @min-[440px]/row:row-span-2"
                >
                    {/* 消せないときも見えないまま枠を残し、「やめる」を押そうとしたところに「削除」が出ない
                        ようにする。旧版だけが残っているときも消せる。 */}
                    <Button
                        size="sm"
                        variant="ghost"
                        data-row-action="delete"
                        className={cn(
                            "px-2 [@media(pointer:coarse)]:h-10",
                            !removable && "invisible",
                        )}
                        disabled={!removable || disabled || locked}
                        aria-hidden={!removable || undefined}
                        tabIndex={removable ? undefined : -1}
                        aria-describedby={removable ? lockedReasonId : undefined}
                        aria-label={t("nnue.library.deleteModelButtonLabel", {
                            name: config.displayName,
                        })}
                        onClick={(event) => onDelete(event.currentTarget)}
                    >
                        {t("common.deleteButton")}
                    </Button>
                    {/* 取得が終わっても要素が替わらないので、ボタンにあったフォーカスはそのまま残り、ほかの場所に
                        あれば動かない。取得済みのときは押せず、Tab でも止まらない。 */}
                    <Button
                        size="sm"
                        variant={done ? "ghost" : "outline"}
                        data-row-action="primary"
                        className={cn(
                            "px-2 @min-[440px]/row:px-3 [@media(pointer:coarse)]:h-10",
                            done
                                ? "pointer-events-none border border-transparent text-status-success"
                                : "aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
                        )}
                        // 保存中・取得済みは押せないが、無効にはしない（無効にするとフォーカスが外れる）。
                        disabled={!downloading && !done && disabled}
                        aria-disabled={saving || done || undefined}
                        tabIndex={done ? -1 : undefined}
                        aria-label={
                            downloading
                                ? t("nnue.library.cancelDownloadButtonLabel", {
                                      name: config.displayName,
                                  })
                                : undefined
                        }
                        onClick={() => {
                            if (done) return;
                            if (!downloading) onDownload();
                            else if (!saving) onStop();
                        }}
                    >
                        <span className="grid place-items-center">
                            {PRIMARY_LABELS.map((label) => (
                                <span
                                    key={label}
                                    aria-hidden
                                    className="invisible col-start-1 row-start-1"
                                >
                                    {t(label)}
                                </span>
                            ))}
                            {/* 枠の見えない「保存済み」は、ボタンの内側の余白を打ち消して行の右端にそろえる。 */}
                            <span
                                className={cn(
                                    "col-start-1 row-start-1",
                                    done && "-mr-2 justify-self-end @min-[440px]/row:-mr-3",
                                )}
                            >
                                {t(primaryLabel)}
                            </span>
                        </span>
                    </Button>
                </div>
                <div className="col-span-3 col-start-1 row-start-3 grid self-start text-xs leading-4 @min-[440px]/row:col-span-2 @min-[440px]/row:col-start-2">
                    <p
                        className={cn(
                            "col-start-1 row-start-1 text-wafuu-sumi-light @min-[440px]/row:text-sm",
                            (downloading || notice) && "invisible",
                            done && speedLine && "@max-[440px]/row:invisible",
                        )}
                    >
                        {text.description}
                    </p>
                    {FAILURE_NOTICES_LIST.map((variant) => (
                        <p
                            key={variant.label}
                            aria-hidden
                            className="invisible col-start-1 row-start-1 flex flex-col"
                        >
                            <span className="font-semibold">{t(variant.label)}</span>
                            <span>{t(variant.guide)}</span>
                        </p>
                    ))}
                    {[
                        t("nnue.library.downloadProgressMessage", { percent: 100 }),
                        t("nnue.library.verifyingMessage"),
                    ].map((label) => (
                        <p
                            key={label}
                            aria-hidden
                            className="invisible col-start-1 row-start-1 flex flex-col gap-1"
                        >
                            <span className="h-2" />
                            <span>{label}</span>
                        </p>
                    ))}
                    <div
                        aria-live="polite"
                        className="col-start-1 row-start-1 flex flex-col gap-1 text-wafuu-sumi-light"
                    >
                        {progress && (
                            <>
                                <Progress
                                    value={progress.phase === "downloading" ? percent : undefined}
                                />
                                <span>
                                    {progress.phase === "downloading"
                                        ? t("nnue.library.downloadProgressMessage", { percent })
                                        : t("nnue.library.verifyingMessage")}
                                </span>
                            </>
                        )}
                        {/* 取得が終わったことは、フォーカスがどこにあってもここで読み上げる。 */}
                        {announceSaved && (
                            <span className="sr-only">
                                {t("nnue.library.presetSavedMessage", { name: config.displayName })}
                            </span>
                        )}
                    </div>
                    <p
                        role="alert"
                        title={failure ? getNnueErrorMessage(failure) : undefined}
                        className="col-start-1 row-start-1 flex flex-col text-destructive"
                    >
                        {notice && (
                            <>
                                <span className="font-semibold">{t(notice.label)}</span>
                                <span>{t(notice.guide)}</span>
                            </>
                        )}
                    </p>
                </div>
                {speedLine && (
                    <div
                        className={cn(
                            "col-span-3 col-start-1 row-start-3 @min-[440px]/row:col-span-2 @min-[440px]/row:col-start-2 @min-[440px]/row:row-start-4",
                            !done && "@max-[440px]/row:invisible",
                        )}
                    >
                        {speedLine}
                    </div>
                )}
            </div>
        </li>
    );
}
