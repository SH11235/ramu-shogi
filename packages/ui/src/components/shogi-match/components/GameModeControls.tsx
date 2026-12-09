import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "../../alert-dialog";
import { Button } from "../../button";

interface PlayingModeControlsProps {
    /** 停止ボタンのクリックハンドラ */
    onStop: () => void;
    /** 投了ボタンのクリックハンドラ */
    onResign?: () => void;
    /** 待ったボタンのクリックハンドラ */
    onUndo?: () => void;
    /** 待った可能かどうか */
    canUndo?: boolean;
}

/**
 * 対局中のコントロールボタン
 * 停止・投了・待った
 */
export function PlayingModeControls({
    onStop,
    onResign,
    onUndo,
    canUndo = false,
}: PlayingModeControlsProps): ReactElement {
    return (
        <>
            <Button type="button" onClick={onStop} variant="destructive">
                {t("match.gameModeControls.stopButton")}
            </Button>
            {onResign && (
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button type="button" variant="outline">
                            {t("match.playControls.resignButton")}
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>
                                {t("match.playControls.resignTitle")}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {t("match.playControls.resignDescription")}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                            <AlertDialogAction onClick={onResign}>
                                {t("match.playControls.resignConfirmButton")}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
            {onUndo && (
                <Button type="button" onClick={onUndo} variant="outline" disabled={!canUndo}>
                    {t("match.playControls.undoButton")}
                </Button>
            )}
        </>
    );
}

interface PausedModeControlsProps {
    /** 対局再開ボタンのクリックハンドラ */
    onResume: () => void;
    /** 局面編集ボタンのクリックハンドラ */
    onEnterEditMode?: () => void;
    /** 投了ボタンのクリックハンドラ */
    onResign?: () => void;
    /** 設定ボタン（対局再開と局面編集の間に表示） */
    settingsButton?: React.ReactNode;
}

/**
 * 一時停止中のコントロールボタン
 * 対局再開・対局設定・局面編集・投了
 */
export function PausedModeControls({
    onResume,
    onEnterEditMode,
    onResign,
    settingsButton,
}: PausedModeControlsProps): ReactElement {
    return (
        <>
            <Button type="button" onClick={onResume}>
                {t("match.gameModeControls.resumeButton")}
            </Button>
            {settingsButton}
            {onEnterEditMode && (
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button type="button" variant="outline">
                            {t("match.gameModeControls.editPositionButton")}
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>
                                {t("match.gameModeControls.editConfirmationTitle")}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {t("match.gameModeControls.editConfirmationDescription")}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter className="sm:justify-center">
                            <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                            <AlertDialogAction onClick={onEnterEditMode}>
                                {t("match.gameModeControls.enterEditModeButton")}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
            {onResign && (
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button type="button" variant="outline">
                            {t("match.playControls.resignButton")}
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>
                                {t("match.playControls.resignTitle")}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {t("match.playControls.resignDescription")}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                            <AlertDialogAction onClick={onResign}>
                                {t("match.playControls.resignConfirmButton")}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
        </>
    );
}
