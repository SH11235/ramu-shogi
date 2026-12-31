/**
 * スマートフォンの表示の切り替えの行に置く、下から出す 2 つの一覧。
 *
 * - 「コピー ▾」: よく使う棋譜・局面の書き出しだけを集める。
 * - 「操作」: 解析の設定を一番上に置き、この局面での操作とノートの操作を続ける。どの項目も、低い画面でも
 *   送らずに見える数に収める（キーボードの操作の説明は、指で使う画面では出さない）。
 *
 * ノートの操作は 2 列に並べる。横に倒した画面では高さが無いので、一覧の全体を 2 列に、ノートの操作を 4 列にする。
 *
 * まとまりは見出しではなく区切りの線で分け、項目の名前に対象を入れる（PC の盤の下の行と同じ言い方）。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";
import { BottomSheet } from "../shogi-match/components/BottomSheet";
import {
    ChevronDownIcon,
    CopyIcon,
    DownloadIcon,
    ImageIcon,
    PlayIcon,
    SettingsIcon,
} from "./StudyIcons";
import { StudySettingsSummary } from "./StudySettingsSummary";
import type { StudyKifuFormat } from "./studyFile";
import type { StudyAnalysisSettingsSummary } from "./useStudyAnalysis";

interface StudyMobileMenuItem {
    label: string;
    icon?: ReactNode;
    /** 右に小さく添える補足（例: コメントがあること）。 */
    note?: ReactNode;
    disabled?: boolean;
    usageAction?: string;
    run: () => void;
    /**
     * 一覧を閉じたあとにフォーカスを移す先。渡さなければ、一覧を開いたボタンへ戻す（その場に開く欄へ
     * 移したいときに使う）。
     */
    focusAfterClose?: () => HTMLElement | null;
    /** ダイアログを重ねず、一覧を閉じ終えてから操作する。 */
    runAfterClose?: boolean;
}

type CloseThen = (
    fn: () => void,
    focusAfterClose?: () => HTMLElement | null,
    runAfterClose?: boolean,
) => () => void;

const ITEM_CLASS =
    "flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-left text-sm text-wafuu-sumi transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";
const FORMAT_BUTTON_CLASS =
    "h-9 min-w-12 rounded-md border border-border bg-card px-2 text-xs font-medium text-wafuu-sumi transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-card";
const TRIGGER_CLASS =
    "inline-flex h-10 shrink-0 items-center justify-center gap-0.5 whitespace-nowrap rounded-md border border-border bg-background text-sm text-wafuu-sumi transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const ICON_SLOT_CLASS = "flex w-4 shrink-0 justify-center text-wafuu-sumi-light";
const DIVIDER_CLASS = "mt-1 border-t border-border pt-1";
const LANDSCAPE_COLUMNS_CLASS =
    "landscape-phone:grid landscape-phone:grid-cols-2 landscape-phone:items-start landscape-phone:gap-x-2";
/** 横に倒した画面で隣の列に並ぶまとまり。上の線と余白を外して、隣の列と行をそろえる。 */
const LANDSCAPE_INLINE_CLASS =
    "landscape-phone:mt-0 landscape-phone:border-t-0 landscape-phone:pt-0";

/**
 * 「操作」のボタンから開く一覧の器。項目を押したら閉じてから動かす。
 * BottomSheet は開いたときに中へフォーカスを移さないので、描いたあとで最初の項目へ移す
 * （閉じたときは、Radix がボタンへ戻す）。
 */
function MobileSheet({
    title,
    triggerLabel,
    triggerContent,
    triggerTrailingIcon,
    triggerId,
    needsAttention = false,
    onOpenChange,
    children,
}: {
    title: string;
    /** ボタンの名前。短い表示を渡したときは、読み上げとツールチップに使う。 */
    triggerLabel: string;
    /**
     * アイコンや短いラベルを渡すと、ボタンを正方形にする（表示の切り替えのタブに幅を残すため）。
     * 言語によってはラベルが正方形に収まらないので、そのときは文字の幅まで広げる。
     */
    triggerContent?: ReactNode;
    /** ラベルの右に置く印。幅の狭い画面でも外さない。 */
    triggerTrailingIcon?: ReactNode;
    triggerId?: string;
    /** 中に対応が要ることがある。ボタンに印を付ける。 */
    needsAttention?: boolean;
    onOpenChange?: (open: boolean) => void;
    children: (close: CloseThen) => ReactNode;
}): ReactElement {
    const [open, setOpenState] = useState(false);
    // 中身の更新で描き直しても、開いたときの 1 回だけにする。
    const focusOnMount = useRef(false);
    const focusFirstItem = (list: HTMLDivElement | null): void => {
        if (!list || !focusOnMount.current) return;
        focusOnMount.current = false;
        setTimeout(
            () =>
                list
                    .querySelector<HTMLButtonElement>(
                        "button:not(:disabled):not([data-menu-info] *)",
                    )
                    ?.focus(),
            0,
        );
    };
    const setOpen = (next: boolean): void => {
        focusOnMount.current = next;
        setOpenState(next);
        onOpenChange?.(next);
    };
    const focusAfterCloseRef = useRef<(() => HTMLElement | null) | null>(null);
    const runAfterCloseRef = useRef<(() => void) | null>(null);
    const close: CloseThen = (fn, focusAfterClose, runAfterClose) => () => {
        focusAfterCloseRef.current = focusAfterClose ?? null;
        runAfterCloseRef.current = runAfterClose ? fn : null;
        setOpen(false);
        if (!runAfterClose) fn();
    };
    return (
        <BottomSheet
            open={open}
            onOpenChange={(next) => {
                focusAfterCloseRef.current = null;
                runAfterCloseRef.current = null;
                setOpen(next);
            }}
            onCloseAutoFocus={(event) => {
                const target = focusAfterCloseRef.current?.();
                focusAfterCloseRef.current = null;
                const run = runAfterCloseRef.current;
                runAfterCloseRef.current = null;
                if (run) requestAnimationFrame(run);
                if (!target) return;
                event.preventDefault();
                target.focus();
            }}
            title={title}
            height="auto"
            trigger={
                triggerContent ? (
                    <button
                        id={triggerId}
                        type="button"
                        aria-label={
                            needsAttention
                                ? `${triggerLabel}${t("study.saveStatus.needsAttentionLabel")}`
                                : triggerLabel
                        }
                        title={triggerLabel}
                        className={cn(
                            TRIGGER_CLASS,
                            "relative",
                            triggerTrailingIcon
                                ? "pr-1.5 pl-2.5 max-[26.25em]:min-w-10 max-[26.25em]:px-1.5 landscape-phone:max-[48em]:min-w-10 landscape-phone:max-[48em]:px-1.5"
                                : "min-w-10 px-1.5",
                        )}
                    >
                        {triggerContent}
                        {triggerTrailingIcon}
                        {needsAttention && (
                            <span
                                aria-hidden="true"
                                className="absolute top-1 right-1 h-2 w-2 rounded-full bg-status-warning ring-2 ring-background"
                            />
                        )}
                    </button>
                ) : (
                    <button
                        id={triggerId}
                        type="button"
                        className={cn(TRIGGER_CLASS, "pr-1.5 pl-2.5")}
                    >
                        {triggerLabel}
                        {triggerTrailingIcon}
                    </button>
                )
            }
        >
            <div
                ref={focusFirstItem}
                className="-mx-1 flex flex-col [@media(min-height:481px)_and_(max-height:700px)]:-my-2 landscape-phone:-my-3.5"
            >
                {children(close)}
            </div>
        </BottomSheet>
    );
}

function renderItem(
    {
        label,
        icon,
        note,
        disabled,
        usageAction,
        run,
        focusAfterClose,
        runAfterClose,
    }: StudyMobileMenuItem,
    close: CloseThen,
): ReactElement {
    return (
        <button
            key={label}
            type="button"
            className={ITEM_CLASS}
            data-usage-action={usageAction}
            disabled={disabled}
            onClick={close(run, focusAfterClose, runAfterClose)}
        >
            <span className={ICON_SLOT_CLASS}>{icon}</span>
            <span className="flex-1 whitespace-nowrap">{label}</span>
            {note && (
                <span className="flex min-w-0 justify-end text-xs text-wafuu-sumi-light">
                    {note}
                </span>
            )}
        </button>
    );
}

interface StudyMobileCopyMenuProps {
    triggerId?: string;
    onPlayFromPosition?: () => void;
    /** 表示している手順を、表示中の解析の評価値とコメントつきでコピーする。 */
    onCopyKifu: (format: StudyKifuFormat) => void;
    /** 表示している手順をファイルに保存する。渡さなければ項目を出さない（保存できない環境）。 */
    onBookExport?: () => void;
    onSaveKifu?: (format: StudyKifuFormat) => void;
    /** CSA で書き出せない理由（パスを含む手順など）。あれば CSA のボタンを押せなくして添える。 */
    csaUnavailableReason?: string;
    /** いま見ている局面までの手順を SFEN でコピーする。 */
    onCopySfen: () => void;
    /** 局面図の画像を作るダイアログを開く。渡さなければ出さない（コピーも保存もできない環境）。 */
    onOpenDiagram?: () => void;
    /** 開いているかどうかを知らせる（開いている間、画面側は矢印キーでの局面の移動を止める）。 */
    onOpenChange?: (open: boolean) => void;
}

/**
 * 「コピー ▾」。押すとすぐにはコピーせず、何をどの形式で書き出すかを選ぶ一覧を開く（▾ はその印）。
 * どの行も「名前＋形式のボタン」の形にそろえ、形式のボタンを 1 回押せば書き出して閉じる。
 */
export function StudyMobileCopyMenu({
    triggerId,
    onPlayFromPosition,
    onCopyKifu,
    onBookExport,
    onSaveKifu,
    csaUnavailableReason,
    onCopySfen,
    onOpenDiagram,
    onOpenChange,
}: StudyMobileCopyMenuProps): ReactElement {
    const title = onPlayFromPosition
        ? t("study.mobileMenu.exportAndPlayTitle")
        : t("study.mobileMenu.exportTitle");
    return (
        <MobileSheet
            title={title}
            triggerId={triggerId}
            triggerLabel={title}
            triggerContent={<CopyIcon />}
            // 狭い画面と、横に倒して右の列が狭い画面では、表示の切り替えの名前に幅を譲るため、開く印を省いて
            // 幅を詰める（境目はタブの並べ方と同じ）。
            triggerTrailingIcon={
                <ChevronDownIcon className="h-3.5 w-3.5 text-wafuu-sumi-light max-[26.25em]:hidden landscape-phone:max-[48em]:hidden" />
            }
            onOpenChange={onOpenChange}
        >
            {(close) => {
                const row = (
                    label: string,
                    icon: ReactNode,
                    formats: Array<{ name: string; disabled?: boolean; run: () => void }>,
                ): ReactElement => (
                    <div className="flex min-h-11 items-center gap-2.5 px-3">
                        <span className={ICON_SLOT_CLASS}>{icon}</span>
                        <span className="flex-1 text-sm text-wafuu-sumi">{label}</span>
                        {formats.map((format) => (
                            <button
                                key={format.name}
                                type="button"
                                aria-label={`${label}（${format.name}）`}
                                title={format.disabled ? csaUnavailableReason : undefined}
                                disabled={format.disabled}
                                className={FORMAT_BUTTON_CLASS}
                                onClick={close(format.run)}
                            >
                                {format.name}
                            </button>
                        ))}
                    </div>
                );
                const kifuFormats = (action: (format: StudyKifuFormat) => void) => [
                    { name: "KIF", run: () => action("kif") },
                    {
                        name: "CSA",
                        disabled: csaUnavailableReason !== undefined,
                        run: () => action("csa"),
                    },
                ];
                return (
                    <div className={LANDSCAPE_COLUMNS_CLASS}>
                        {row(
                            t("study.mobileMenu.copyKifuGroupLabel"),
                            <CopyIcon />,
                            kifuFormats(onCopyKifu),
                        )}
                        {row(t("study.mobileMenu.copySfenGroupLabel"), <CopyIcon />, [
                            { name: "SFEN", run: onCopySfen },
                        ])}
                        {onOpenDiagram &&
                            renderItem(
                                {
                                    label: t("study.diagram.openButton"),
                                    icon: <ImageIcon />,
                                    usageAction: "study.diagram",
                                    runAfterClose: true,
                                    run: onOpenDiagram,
                                },
                                close,
                            )}
                        {onSaveKifu && (
                            <div className={cn(DIVIDER_CLASS, LANDSCAPE_INLINE_CLASS)}>
                                {row(
                                    t("study.mobileMenu.saveKifuGroupLabel"),
                                    <DownloadIcon />,
                                    kifuFormats(onSaveKifu),
                                )}
                            </div>
                        )}
                        {onBookExport && (
                            <button
                                type="button"
                                className="flex min-h-11 w-full items-center gap-2.5 px-3 text-sm"
                                onClick={close(onBookExport)}
                            >
                                <DownloadIcon />
                                {t("study.mobileMenu.exportBookButton")}
                            </button>
                        )}
                        {onPlayFromPosition && (
                            <div className={cn(DIVIDER_CLASS, LANDSCAPE_INLINE_CLASS)}>
                                {renderItem(
                                    {
                                        label: t("study.mobileMenu.playFromPositionButton"),
                                        icon: <PlayIcon />,
                                        run: onPlayFromPosition,
                                    },
                                    close,
                                )}
                            </div>
                        )}
                        {csaUnavailableReason && (
                            <p className="px-3 pt-1 pb-1 pl-[2.375rem] text-xs text-wafuu-sumi-light">
                                {csaUnavailableReason}
                            </p>
                        )}
                    </div>
                );
            }}
        </MobileSheet>
    );
}

interface StudyMobileMenuProps {
    /** 解析の設定を開く。いまの設定の要点を右に添える。渡さなければ項目を出さない。 */
    analysisSettings?: { summary: StudyAnalysisSettingsSummary; run: () => void };
    /** この局面での操作（この局面から対局・コメントなど）。 */
    positionItems?: StudyMobileMenuItem[];
    /** ノートの操作（新しいノート・共有・表題の変更・盤の反転など）。 */
    noteItems?: StudyMobileMenuItem[];
    /** 一覧の先頭に小さく出す、ノートの情報（表題・対局者・保存先など）。 */
    info?: (
        closeThen: (run: () => void, focusAfterClose?: () => HTMLElement | null) => void,
    ) => ReactNode;
    /** 対応が要ること（保存の失敗など）が `info` にある。 */
    needsAttention?: boolean;
    /** 開いているかどうかを知らせる（開いている間、画面側は矢印キーでの局面の移動を止める）。 */
    onOpenChange?: (open: boolean) => void;
    /** 「操作」のボタンの id（メニューから開いたダイアログを閉じたとき、フォーカスを戻す先）。 */
    triggerId?: string;
}

/** 「操作」。解析の設定・この局面での操作・ノートの操作。 */
export function StudyMobileMenu({
    analysisSettings,
    positionItems = [],
    noteItems = [],
    info,
    needsAttention,
    onOpenChange,
    triggerId,
}: StudyMobileMenuProps): ReactElement {
    return (
        <MobileSheet
            title={t("study.mobileMenu.actionsTitle")}
            triggerLabel={t("study.mobileMenu.actionsTriggerLabel")}
            triggerContent={t("study.mobileMenu.actionsButton")}
            triggerId={triggerId}
            needsAttention={needsAttention}
            onOpenChange={onOpenChange}
        >
            {(close) => {
                const groups = [
                    {
                        key: "analysis",
                        items: analysisSettings
                            ? [
                                  {
                                      label: t("study.mobileMenu.analysisSettingsMenuLabel"),
                                      icon: <SettingsIcon />,
                                      note: (
                                          <StudySettingsSummary
                                              summary={analysisSettings.summary}
                                          />
                                      ),
                                      run: analysisSettings.run,
                                  },
                              ]
                            : [],
                    },
                    { key: "position", items: positionItems },
                    { key: "note", items: noteItems },
                ].filter((group) => group.items.length > 0);
                return (
                    <>
                        {info && (
                            <div
                                data-menu-info=""
                                className="mb-1 border-b border-border px-1 pb-2"
                            >
                                {info((run, focusAfterClose) => close(run, focusAfterClose)())}
                            </div>
                        )}
                        <div className={LANDSCAPE_COLUMNS_CLASS}>
                            {groups.map((group, index) => (
                                <div
                                    key={group.key}
                                    className={cn(
                                        index > 0 && DIVIDER_CLASS,
                                        group.key === "note"
                                            ? "grid grid-cols-2 gap-x-2 landscape-phone:col-span-2 landscape-phone:grid-cols-4"
                                            : LANDSCAPE_INLINE_CLASS,
                                    )}
                                >
                                    {group.items.map((item) => renderItem(item, close))}
                                </div>
                            ))}
                        </div>
                    </>
                );
            }}
        </MobileSheet>
    );
}
