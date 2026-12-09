import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../../button";
import type { GameMode, Message } from "../types";
import { PausedModeControls, PlayingModeControls } from "./GameModeControls";
import type { PassDisabledReason } from "./PassButton";
import { PassButton } from "./PassButton";

/** 設定アイコン（歯車） */
function SettingsIcon(): ReactElement {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="mr-1.5"
        >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
    );
}

/** 棋譜読込ボタン */
function ImportButton({ onClick }: { onClick: () => void }): ReactElement {
    return (
        <Button type="button" onClick={onClick} variant="outline">
            <SettingsIcon />
            {t("match.matchControls.importKifuButton")}
        </Button>
    );
}

/**
 * メッセージの置き方。盤の列は中身の幅に合わせて決まる（w-fit）ので、長い文をそのまま置くと列ごと
 * 横に広がって、左右の欄に重なる。幅の計算には加えず（w-0）、列の幅いっぱいで折り返す（min-w-full。
 * 外側の要素を w-full にして、盤の列の幅を受け取る）。
 */
const MESSAGE_CLASS = "w-0 min-w-full whitespace-pre-line break-words text-center text-sm";

/** メッセージ種類に応じたスタイルクラス */
const MESSAGE_STYLES: Record<Message["type"], string> = {
    error: "text-destructive",
    warning: "text-status-warning",
    success: "text-status-success",
};

interface MatchControlsProps {
    /** 平手に戻すボタンのクリックハンドラ */
    onResetToStartpos: () => void;
    /** 停止ボタンのクリックハンドラ */
    onStop: () => void;
    /** 対局開始ボタンのクリックハンドラ */
    onStart: () => void;
    /** 検討モード開始ボタンのクリックハンドラ */
    onStartReview?: () => void;
    /** 局面編集モードに戻るボタンのクリックハンドラ */
    onEnterEditMode?: () => void;
    /** 投了ボタンのクリックハンドラ */
    onResign?: () => void;
    /** 待ったボタンのクリックハンドラ */
    onUndo?: () => void;
    /** 待った可能かどうか（手数が1以上） */
    canUndo?: boolean;
    /** 対局中かどうか */
    isMatchRunning: boolean;
    /** 現在のゲームモード */
    gameMode?: GameMode;
    /** メッセージ */
    message: Message | null;
    /** 「棋譜読込」ボタン（棋譜/局面インポートのダイアログを開く）のクリックハンドラ */
    onOpenImport?: () => void;
    /**
     * 棋譜を見るだけの画面か。true のとき、対局を始める・棋譜を読み込む・局面を編集する・
     * 平手に戻すボタンを出さない。
     */
    viewerMode?: boolean;
    /** パス関連のprops（パス機能有効時のみ渡される） */
    passProps?: {
        /** パス可能かどうか */
        canPass: boolean;
        /** パス不可の理由 */
        disabledReason?: PassDisabledReason;
        /** パスボタン押下時のコールバック */
        onPass: () => void;
        /** 残りパス権数 */
        remainingPassRights: number;
        /** 確認ダイアログを表示するかどうか */
        showConfirmDialog?: boolean;
    };
}

export function MatchControls({
    onResetToStartpos,
    onStop,
    onStart,
    onStartReview,
    onEnterEditMode,
    onResign,
    onUndo,
    canUndo = false,
    isMatchRunning,
    gameMode = "editing",
    message,
    onOpenImport,
    viewerMode = false,
    passProps,
}: MatchControlsProps): ReactElement {
    const isEditMode = gameMode === "editing";
    const isReviewMode = gameMode === "reviewing";
    const isPausedMode = gameMode === "paused";

    // 棋譜を見るだけの画面では、メッセージだけを出す（盤は操作できないので、検討や編集の案内は
    // 出さない）。
    if (viewerMode && !isMatchRunning) {
        return (
            <div className="flex w-full flex-col items-center gap-2">
                {message && (
                    <div className={`${MESSAGE_CLASS} ${MESSAGE_STYLES[message.type]}`}>
                        {message.text}
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="flex w-full flex-col items-center gap-2">
            {/* ボタン行 */}
            <div className="flex gap-2 flex-wrap justify-center min-h-[36px] items-center">
                {/* 対局中: 停止・投了・待った・パスボタン */}
                {isMatchRunning ? (
                    <>
                        <PlayingModeControls
                            onStop={onStop}
                            onResign={onResign}
                            onUndo={onUndo}
                            canUndo={canUndo}
                        />
                        {passProps && (
                            <PassButton
                                canPass={passProps.canPass}
                                disabledReason={passProps.disabledReason}
                                onPass={passProps.onPass}
                                remainingPassRights={passProps.remainingPassRights}
                                showConfirmDialog={passProps.showConfirmDialog}
                            />
                        )}
                    </>
                ) : (
                    <>
                        {/* 編集モード時: [対局開始] [棋譜読込] [平手に戻す] [検討開始] */}
                        {isEditMode && (
                            <>
                                <Button type="button" onClick={onStart}>
                                    {t("match.setup.startButton")}
                                </Button>
                                {onOpenImport && <ImportButton onClick={onOpenImport} />}
                                <Button type="button" onClick={onResetToStartpos} variant="outline">
                                    {t("match.playControls.resetPositionButton")}
                                </Button>
                                {onStartReview && (
                                    <Button
                                        type="button"
                                        onClick={onStartReview}
                                        variant="secondary"
                                    >
                                        {t("match.matchControls.startReviewButton")}
                                    </Button>
                                )}
                            </>
                        )}

                        {/* 検討モード時: [対局開始] [棋譜読込] [平手に戻す] [局面編集] */}
                        {isReviewMode && (
                            <>
                                <Button type="button" onClick={onStart}>
                                    {t("match.setup.startButton")}
                                </Button>
                                {onOpenImport && <ImportButton onClick={onOpenImport} />}
                                <Button type="button" onClick={onResetToStartpos} variant="outline">
                                    {t("match.playControls.resetPositionButton")}
                                </Button>
                                {onEnterEditMode && (
                                    <Button
                                        type="button"
                                        onClick={onEnterEditMode}
                                        variant="outline"
                                    >
                                        {t("match.matchControls.editPositionButton")}
                                    </Button>
                                )}
                            </>
                        )}

                        {/* 一時停止モード時: [対局再開] [棋譜読込] [局面編集] [投了] */}
                        {isPausedMode && (
                            <PausedModeControls
                                onResume={onStart}
                                onEnterEditMode={onEnterEditMode}
                                onResign={onResign}
                                settingsButton={
                                    onOpenImport && <ImportButton onClick={onOpenImport} />
                                }
                            />
                        )}
                    </>
                )}
            </div>

            {/* モード表示 */}
            {isEditMode && (
                <div className="flex flex-col gap-0.5 text-xs text-wafuu-sumi-light text-center">
                    <div>{t("match.matchControls.editModeDescription")}</div>
                    <div className="text-xs opacity-80">
                        {t("match.matchControls.editModeShortcuts")}
                    </div>
                </div>
            )}
            {isReviewMode && (
                <div className="text-xs text-wafuu-sumi-light">
                    {t("match.matchControls.reviewModeDescription")}
                </div>
            )}

            {/* メッセージ */}
            {message && (
                <div className={`${MESSAGE_CLASS} ${MESSAGE_STYLES[message.type]}`}>
                    {message.text}
                </div>
            )}
        </div>
    );
}
