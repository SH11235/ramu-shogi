/**
 * PC・タブレットの盤の下に置く操作の行。
 *
 * ボタンはすべて同じ枠だけの形にそろえ、意味の違いは位置と縦の罫線で分ける。先頭に書き出す形式
 * （KIF / CSA）の切り替え、次に書き出す操作（棋譜・局面のコピー、ファイルに保存）、最後に、この局面を
 * 別の画面で開く「定跡で見る」「ここから対局」を置く。ボタンの名前に対象を入れて見出しを置かず、
 * 行の高さを 1 段のボタンの高さに抑える。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, Ref } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../button";
import { useLocalStorage } from "../shogi-match/hooks/useLocalStorage";
import { BookIcon, CheckIcon, CopyIcon, DownloadIcon, ImageIcon, PlayIcon } from "./StudyIcons";
import type { StudyKifuFormat } from "./studyFile";

const KIFU_FORMAT_STORAGE_KEY = "shogi:studyKifuFormat";
const COPIED_LABEL_MS = 2000;

// 共通の Button（outline）を、盤の下の 1 段の高さと文字の太さに合わせる。行を高くすると盤が縮むので、
// 指の端末では、見た目を変えずに押せる所だけを上下に 4px ずつ広げる（枠の 1px の内側から数える）。
const BUTTON_CLASS =
    "relative h-8 shrink-0 gap-1 px-1.5 text-xs font-normal shadow-none after:absolute after:-inset-y-[5px] after:inset-x-0 [@media(pointer:coarse)]:after:content-['']";

/**
 * 並びの中で、意味の違う操作の間に引く縦の罫線。行が折り返す幅（並びの幅が 36rem 未満）では、
 * 罫線が行の頭に残らないよう消す。
 */
function GroupRule(): ReactElement {
    return <span aria-hidden className="h-5 w-px shrink-0 bg-border @max-xl:hidden" />;
}

/**
 * 幅が足りないとき、行を折り返して盤を縮めるより先に、SFEN の補足、「ファイル保存」「画像」の順に字を省き、
 * 印だけになったらボタンの間も詰める幅。並ぶボタンで行の幅が変わるので、組み合わせごとに、4 言語のどれでも
 * 1 段に収まる幅を決める。
 */
const NARROW_CLASS = {
    base: {
        sfen: "@max-[41rem]:hidden",
        save: undefined,
        diagram: "@max-[37.5rem]:hidden",
        gap: undefined,
    },
    openInBook: {
        sfen: "@max-[46.5rem]:hidden",
        save: "@max-[44rem]:hidden",
        diagram: "@max-[40.5rem]:hidden",
        gap: "@max-[40.5rem]:gap-x-1",
    },
    bookExport: {
        sfen: "@max-[47.5rem]:hidden",
        save: "@max-[45.5rem]:hidden",
        diagram: "@max-[41rem]:hidden",
        gap: "@max-[41rem]:gap-x-1",
    },
    both: {
        sfen: "@max-[54rem]:hidden",
        save: "@max-[51.5rem]:hidden",
        diagram: "@max-[46.5rem]:hidden",
        gap: "@max-[46.5rem]:gap-x-1",
    },
} as const;

function useCopiedFlash(): { copied: string | null; flash: (label: string) => void } {
    const [copied, setCopied] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(
        () => () => {
            if (timer.current !== null) clearTimeout(timer.current);
        },
        [],
    );
    const flash = (label: string): void => {
        if (timer.current !== null) clearTimeout(timer.current);
        setCopied(label);
        timer.current = setTimeout(() => {
            timer.current = null;
            setCopied(null);
        }, COPIED_LABEL_MS);
    };
    return { copied, flash };
}

/** 最後に選んだ書き出しの形式（ノートをまたいで覚える）。 */
function useStudyKifuFormat(): [StudyKifuFormat, (format: StudyKifuFormat) => void] {
    const [stored, setStored] = useLocalStorage<StudyKifuFormat>(KIFU_FORMAT_STORAGE_KEY, "kif");
    return [stored === "csa" ? "csa" : "kif", setStored];
}

function CopyButton({
    label,
    text,
    copyKey,
    hint,
    hintClassName,
    onCopy,
}: {
    /** 読み上げ用の、何をコピーするか（「棋譜をコピー（KIF）」など）。 */
    label: string;
    /** ボタンに出す文字。 */
    text: string;
    /** コピーする中身の識別（形式・手順・局面）。 */
    copyKey: string;
    hint?: string;
    hintClassName?: string;
    onCopy: () => Promise<boolean>;
}): ReactElement {
    const { copied: copiedKey, flash } = useCopiedFlash();
    // コピーしたあとに形式・局面が変わったら、コピーしていない中身を「コピーしました」と言わない。
    const copied = copiedKey === copyKey;
    return (
        <>
            <Button
                type="button"
                variant="outline"
                aria-label={label}
                title={label}
                className={BUTTON_CLASS}
                onClick={() => {
                    void onCopy().then((ok) => {
                        if (ok) flash(copyKey);
                    });
                }}
            >
                {/* 結果はアイコンだけで返し、文字と幅は変えない。幅が変わると行が折り返し、盤の大きさまで変わる。 */}
                {copied ? <CheckIcon className="text-status-success" /> : <CopyIcon />}
                {text}
                {hint && (
                    <span className={cn("text-xs text-wafuu-sumi-light", hintClassName)}>
                        {hint}
                    </span>
                )}
            </Button>
            <span role="status" className="sr-only">
                {copied ? t("study.actionBar.copiedLabel") : ""}
            </span>
        </>
    );
}

export function StudyActionBar({
    positionKey,
    lineKey,
    onCopyKifu,
    onBookExport,
    onSaveKifu,
    csaUnavailableReason,
    onCopySfen,
    onOpenDiagram,
    diagramButtonId,
    onOpenInBook,
    openInBookDisabled,
    onPlayFromPosition,
    playButtonRef,
}: {
    /** いまの局面の識別（ノードの ID）。 */
    positionKey: string;
    /** 表示中の手順の識別（手順の末端のノードの ID）。 */
    lineKey: string;
    /** 書き出した棋譜を写す。写せたら true。 */
    onCopyKifu: (format: StudyKifuFormat) => Promise<boolean>;
    /** 渡さなければ「ファイルに保存」を出さない（保存できない環境）。 */
    onBookExport?: () => void;
    onSaveKifu?: (format: StudyKifuFormat) => void;
    /** CSA で書き出せない理由。あれば CSA を選べなくし、行の下に添える。 */
    csaUnavailableReason?: string;
    onCopySfen: () => Promise<boolean>;
    /** 局面図の画像を作るダイアログを開く。渡さなければ出さない（コピーも保存もできない環境）。 */
    onOpenDiagram?: () => void;
    diagramButtonId: string;
    onOpenInBook?: () => void;
    openInBookDisabled?: boolean;
    onPlayFromPosition?: () => void;
    playButtonRef?: Ref<HTMLButtonElement>;
}): ReactElement {
    const [storedFormat, setFormat] = useStudyKifuFormat();
    // 選んだ形式は書き換えずに覚えておき、CSA にできる手順へ戻ったら CSA に戻す。
    const format: StudyKifuFormat = csaUnavailableReason !== undefined ? "kif" : storedFormat;
    const formatLabel = format.toUpperCase();
    const csaReasonId = useId();
    const narrow =
        NARROW_CLASS[
            onOpenInBook
                ? onBookExport
                    ? "both"
                    : "openInBook"
                : onBookExport
                  ? "bookExport"
                  : "base"
        ];
    return (
        <div className="@container flex w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-1.5 border-t border-border pt-1.5">
            <fieldset
                aria-label={t("study.actionBar.exportRegionLabel")}
                className={cn(
                    "m-0 flex min-w-0 flex-wrap items-center justify-center gap-x-1.5 gap-y-1.5 border-0 p-0 @max-sm:gap-x-1",
                    narrow.gap,
                )}
            >
                {/* 形式は押すボタンでなく選ぶものなので、枠を付けず文字と下線で選んだ方を示す。 */}
                <fieldset
                    aria-describedby={csaUnavailableReason ? csaReasonId : undefined}
                    className="m-0 inline-flex h-8 items-center gap-1 border-0 p-0"
                >
                    <legend className="sr-only">{t("study.actionBar.formatLegend")}</legend>
                    {(["kif", "csa"] as const).map((option) => {
                        const disabled = option === "csa" && csaUnavailableReason !== undefined;
                        return (
                            <label
                                key={option}
                                title={disabled ? csaUnavailableReason : undefined}
                                className={cn(
                                    "flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-md px-1 text-xs font-medium text-wafuu-sumi-light underline-offset-4 transition-colors hover:text-wafuu-sumi has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring",
                                    format === option &&
                                        "font-bold text-wafuu-sumi underline decoration-wafuu-shu decoration-2",
                                    disabled &&
                                        "cursor-not-allowed opacity-40 hover:text-wafuu-sumi-light",
                                )}
                            >
                                <input
                                    type="radio"
                                    name="study-kifu-format"
                                    className="sr-only"
                                    checked={format === option}
                                    disabled={disabled}
                                    onChange={() => setFormat(option)}
                                />
                                {option.toUpperCase()}
                            </label>
                        );
                    })}
                </fieldset>
                <GroupRule />
                <CopyButton
                    label={t("study.actionBar.copyKifuButtonLabel", { format: formatLabel })}
                    text={t("study.actionBar.copyKifuButton")}
                    copyKey={`${format}:${lineKey}`}
                    onCopy={() => onCopyKifu(format)}
                />
                <CopyButton
                    label={t("study.actionBar.copySfenButtonLabel")}
                    text={t("study.actionBar.copySfenButton")}
                    copyKey={positionKey}
                    hint="SFEN"
                    hintClassName={narrow.sfen}
                    onCopy={onCopySfen}
                />
                {onOpenDiagram && (
                    <Button
                        id={diagramButtonId}
                        data-usage-action="study.diagram"
                        type="button"
                        variant="outline"
                        aria-haspopup="dialog"
                        aria-label={t("study.diagram.openButton")}
                        title={t("study.diagram.openButton")}
                        className={BUTTON_CLASS}
                        onClick={onOpenDiagram}
                    >
                        <ImageIcon />
                        <span className={narrow.diagram}>{t("study.diagram.openShortButton")}</span>
                    </Button>
                )}
                {onSaveKifu && (
                    <Button
                        type="button"
                        variant="outline"
                        aria-label={t("study.actionBar.saveKifuButtonLabel", {
                            format: formatLabel,
                        })}
                        title={t("study.actionBar.saveKifuButtonLabel", { format: formatLabel })}
                        className={BUTTON_CLASS}
                        onClick={() => onSaveKifu(format)}
                    >
                        <DownloadIcon />
                        <span className={narrow.save}>{t("study.actionBar.saveKifuButton")}</span>
                    </Button>
                )}
                {onBookExport && (
                    <Button
                        data-usage-action="study.book_export"
                        type="button"
                        variant="outline"
                        className={BUTTON_CLASS}
                        onClick={onBookExport}
                    >
                        {t("study.actionBar.exportBookButton")}
                    </Button>
                )}
            </fieldset>
            {(onOpenInBook || onPlayFromPosition) && <GroupRule />}
            {onOpenInBook && (
                <Button
                    data-usage-action="study.open_book"
                    type="button"
                    variant="outline"
                    className={BUTTON_CLASS}
                    disabled={openInBookDisabled}
                    onClick={onOpenInBook}
                >
                    <BookIcon />
                    {t("study.workspace.openInBookButton")}
                </Button>
            )}
            {onPlayFromPosition && (
                // 押すと確認のダイアログを開く。
                <Button
                    data-usage-action="study.play_from_position"
                    ref={playButtonRef}
                    type="button"
                    variant="outline"
                    aria-haspopup="dialog"
                    className={BUTTON_CLASS}
                    onClick={onPlayFromPosition}
                >
                    <PlayIcon />
                    {t("study.actionBar.playFromPositionButton")}
                </Button>
            )}
            {csaUnavailableReason && (
                <p id={csaReasonId} className="basis-full text-center text-xs text-status-warning">
                    {csaUnavailableReason}
                </p>
            )}
        </div>
    );
}
