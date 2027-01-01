/**
 * PC・タブレットの盤の下に置く操作の行。
 *
 * ボタンはすべて同じ枠だけの形にそろえ、意味の違いは位置と縦の罫線で分ける。先頭に書き出す形式
 * （KIF / CSA）の切り替え、次に書き出す操作（棋譜・局面のコピー、ファイルに保存）、最後に
 * 「ここから対局」を置く。盤の大きさはこの行の高さを引いて決まるので、行はいつも 1 段にし、幅が
 * 足りないときは折り返さずに文字を短くする。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, Ref } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../button";
import { ChevronIcon } from "../chevron-icon";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import { useLocalStorage } from "../shogi-match/hooks/useLocalStorage";
import { CheckIcon, CopyIcon, DownloadIcon, ImageIcon, PlayIcon } from "./StudyIcons";
import { StudyModeReason } from "./StudyModeReason";
import type { StudyKifuFormat } from "./studyFile";

const KIFU_FORMAT_STORAGE_KEY = "shogi:studyKifuFormat";
const COPIED_LABEL_MS = 2000;

// 共通の Button（outline）を、盤の下の 1 段の高さと文字の太さに合わせる。
const BUTTON_CLASS = "h-8 shrink-0 gap-1 px-1.5 text-xs font-normal shadow-none @max-xl:px-1";

/** 盤の下の行の高さ（上の罫線 1 + 余白 6 + ボタン 32）。盤の大きさの式が引く。 */
export const STUDY_ACTION_BAR_HEIGHT_PX = 39;

/** 並びの中で、意味の違う操作の間に引く縦の罫線。 */
function GroupRule(): ReactElement {
    return <span aria-hidden className="h-5 w-px shrink-0 bg-border" />;
}

/** ボタンの文字。並びの幅が 36rem に満たなければ短い文字にする。 */
function BarText({ text, short }: { text: string; short: string }): ReactElement {
    return (
        <>
            <span className="@max-xl:hidden">{text}</span>
            <span className="hidden @max-xl:inline">{short}</span>
        </>
    );
}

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
    shortText,
    copyKey,
    hint,
    onCopy,
}: {
    /** 読み上げ用の、何をコピーするか（「棋譜をコピー（KIF）」など）。 */
    label: string;
    /** ボタンに出す文字。 */
    text: string;
    shortText: string;
    /** コピーする中身の識別（形式・手順・局面）。 */
    copyKey: string;
    hint?: string;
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
                {/* 結果はアイコンだけで返し、文字と幅は変えない（隣のボタンが動く）。 */}
                {copied ? <CheckIcon className="text-status-success" /> : <CopyIcon />}
                <BarText text={text} short={shortText} />
                {hint && (
                    <span className="text-xs text-wafuu-sumi-light @max-[41rem]:hidden">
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

/** 「ファイル保存」。定跡用の書き出しもできるときは、何を書き出すかの一覧を開く。 */
function SaveButton({
    formatLabel,
    onSaveKifu,
    onBookExport,
}: {
    formatLabel: string;
    onSaveKifu?: () => void;
    onBookExport?: () => void;
}): ReactElement {
    const [open, setOpen] = useState(false);
    const saveLabel = t("study.actionBar.saveKifuButtonLabel", { format: formatLabel });
    const content = (
        <>
            <DownloadIcon />
            <BarText
                text={t("study.actionBar.saveKifuButton")}
                short={t("study.actionBar.saveShortButton")}
            />
            {onBookExport && <ChevronIcon expanded={open} className="size-3" />}
        </>
    );
    if (!onBookExport) {
        return (
            <Button
                type="button"
                variant="outline"
                aria-label={saveLabel}
                title={saveLabel}
                // 一覧を開く印（12px と間 4px）の分を左右に足し、印の有無で幅を変えない（隣のボタンが動く）。
                className={cn(BUTTON_CLASS, "px-3.5 @max-xl:px-3")}
                onClick={onSaveKifu}
            >
                {content}
            </Button>
        );
    }
    const itemClass = "h-10 w-full justify-start px-3 text-sm font-normal";
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    aria-label={t("study.actionBar.saveKifuButton")}
                    title={t("study.actionBar.saveKifuButton")}
                    className={BUTTON_CLASS}
                >
                    {content}
                </Button>
            </PopoverTrigger>
            <PopoverContent
                aria-label={t("study.actionBar.saveKifuButton")}
                align="end"
                collisionPadding={8}
                className="flex w-max flex-col p-1"
            >
                {onSaveKifu && (
                    <Button
                        type="button"
                        variant="ghost"
                        className={itemClass}
                        onClick={() => {
                            setOpen(false);
                            onSaveKifu();
                        }}
                    >
                        {saveLabel}
                    </Button>
                )}
                <Button
                    data-usage-action="study.book_export"
                    type="button"
                    variant="ghost"
                    aria-haspopup="dialog"
                    className={itemClass}
                    onClick={() => {
                        setOpen(false);
                        onBookExport();
                    }}
                >
                    {t("study.actionBar.exportBookButton")}
                </Button>
            </PopoverContent>
        </Popover>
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
    onPlayFromPosition,
    playButtonRef,
}: {
    /** いまの局面の識別（ノードの ID）。 */
    positionKey: string;
    /** 表示中の手順の識別（手順の末端のノードの ID）。 */
    lineKey: string;
    /** 書き出した棋譜を写す。写せたら true。 */
    onCopyKifu: (format: StudyKifuFormat) => Promise<boolean>;
    /** 定跡用に書き出す。渡さなければ「ファイル保存」は押すとすぐ棋譜を保存する。 */
    onBookExport?: () => void;
    /** 渡さなければ棋譜の保存を出さない（保存できない環境）。 */
    onSaveKifu?: (format: StudyKifuFormat) => void;
    /** CSA で書き出せない理由。あれば CSA を選べなくし、押すと理由を出す。 */
    csaUnavailableReason?: string;
    onCopySfen: () => Promise<boolean>;
    /** 局面図の画像を作るダイアログを開く。渡さなければ出さない（コピーも保存もできない環境）。 */
    onOpenDiagram?: () => void;
    diagramButtonId: string;
    onPlayFromPosition?: () => void;
    playButtonRef?: Ref<HTMLButtonElement>;
}): ReactElement {
    const [storedFormat, setFormat] = useStudyKifuFormat();
    // 選んだ形式は書き換えずに覚えておき、CSA にできる手順へ戻ったら CSA に戻す。
    const format: StudyKifuFormat = csaUnavailableReason !== undefined ? "kif" : storedFormat;
    const formatLabel = format.toUpperCase();
    const csaReasonId = useId();
    const csaInputRef = useRef<HTMLInputElement>(null);
    return (
        <div
            data-study-action-bar=""
            className="@container w-full border-t border-border pt-1.5 [&_button]:whitespace-nowrap"
        >
            <div className="flex h-8 items-center justify-center gap-x-1.5 @max-[40rem]:gap-x-1 @max-[28.5rem]:gap-x-0.5">
                <fieldset
                    aria-label={t("study.actionBar.exportRegionLabel")}
                    className="m-0 flex items-center gap-x-1.5 border-0 p-0 @max-[40rem]:gap-x-1 @max-[28.5rem]:gap-x-0.5"
                >
                    {/* 形式は押すボタンでなく選ぶものなので、枠を付けず文字と下線で選んだ方を示す。 */}
                    <fieldset
                        aria-describedby={csaUnavailableReason ? csaReasonId : undefined}
                        className="relative m-0 inline-flex h-8 shrink-0 items-center gap-1 border-0 p-0"
                    >
                        <legend className="sr-only">{t("study.actionBar.formatLegend")}</legend>
                        {(["kif", "csa"] as const).map((option) => {
                            const disabled = option === "csa" && csaUnavailableReason !== undefined;
                            return (
                                <label
                                    key={option}
                                    className={cn(
                                        "flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-md px-1 text-xs font-medium text-wafuu-sumi-light underline-offset-4 transition-colors hover:text-wafuu-sumi has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring",
                                        format === option &&
                                            "font-bold text-wafuu-sumi underline decoration-wafuu-shu decoration-2",
                                        disabled &&
                                            "cursor-not-allowed opacity-40 hover:text-wafuu-sumi-light",
                                    )}
                                >
                                    <input
                                        ref={option === "csa" ? csaInputRef : undefined}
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
                        {csaUnavailableReason && (
                            <>
                                <span id={csaReasonId} className="sr-only">
                                    {csaUnavailableReason}
                                </span>
                                <StudyModeReason
                                    label={csaUnavailableReason}
                                    reason={csaUnavailableReason}
                                    compact={false}
                                    restoreTo={csaInputRef}
                                    className="end-0 w-8"
                                />
                            </>
                        )}
                    </fieldset>
                    <GroupRule />
                    <CopyButton
                        label={t("study.actionBar.copyKifuButtonLabel", { format: formatLabel })}
                        text={t("study.actionBar.copyKifuButton")}
                        shortText={t("study.actionBar.recordShortButton")}
                        copyKey={`${format}:${lineKey}`}
                        onCopy={() => onCopyKifu(format)}
                    />
                    <CopyButton
                        label={t("study.actionBar.copySfenButtonLabel")}
                        text={t("study.actionBar.copySfenButton")}
                        shortText={t("study.actionBar.positionShortButton")}
                        copyKey={positionKey}
                        hint="SFEN"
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
                            <span className="@max-[37.5rem]:hidden">
                                {t("study.diagram.openShortButton")}
                            </span>
                        </Button>
                    )}
                    {(onSaveKifu || onBookExport) && (
                        <SaveButton
                            formatLabel={formatLabel}
                            onSaveKifu={onSaveKifu && (() => onSaveKifu(format))}
                            onBookExport={onBookExport}
                        />
                    )}
                </fieldset>
                {onPlayFromPosition && (
                    <>
                        <GroupRule />
                        {/* 押すと確認のダイアログを開く。 */}
                        <Button
                            data-usage-action="study.play_from_position"
                            ref={playButtonRef}
                            type="button"
                            variant="outline"
                            aria-haspopup="dialog"
                            aria-label={t("study.actionBar.playFromPositionButton")}
                            title={t("study.actionBar.playFromPositionButton")}
                            className={BUTTON_CLASS}
                            onClick={onPlayFromPosition}
                        >
                            <PlayIcon />
                            <span className="@max-[27rem]:hidden">
                                {t("study.actionBar.playFromPositionButton")}
                            </span>
                        </Button>
                    </>
                )}
            </div>
        </div>
    );
}
