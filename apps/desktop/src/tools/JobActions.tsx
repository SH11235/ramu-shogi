import { t } from "@shogi/i18n";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
} from "@shogi/ui";
import { type ReactElement, useState } from "react";
import type { JobAction, JobActionSet } from "./jobState";

export type JobActionHandler = (action: JobAction) => void;

const destructiveOutline = "text-destructive hover:text-destructive";
/**
 * 右の列では縦に積み、1 列になる幅では横に並べる (縦に積むと、進みのすぐ下の結果を画面の外へ押し出す)。
 */
const GROUP = "flex flex-col gap-2 max-lg:w-64";
const BUTTON = "w-full max-lg:w-auto";

interface JobActionsProps {
    actions: JobActionSet;
    continuation: boolean;
    resumeHint: string;
    /** 「止める」の直下に出す、どこで止まるかの 1 行。 */
    stopHint: string;
    /** 続きから実行できない理由 (元の実行ファイルが無いなど)。 */
    resumeBlockedReason: string | null;
    /** 「もう一度」を今は押せない理由 (計画を確かめている途中・断られた)。押せるなら null。 */
    rerunBlockedReason: string | null;
    /** 朱の「場所を開く」が開くものの名前 (棋譜・出力など)。 */
    outputName: string;
    busy: boolean;
    error: string | null;
    onAction: JobActionHandler;
}

/** ジョブの詳細の右の列の先頭に置く操作。朱は、終わったジョブの次の一手にだけ使う。 */
export function JobActions({
    actions,
    continuation,
    resumeHint,
    stopHint,
    resumeBlockedReason,
    rerunBlockedReason,
    outputName,
    busy,
    error,
    onAction,
}: JobActionsProps): ReactElement | null {
    const [confirmForce, setConfirmForce] = useState(false);
    const { primary } = actions;
    const resumeLabel = t(
        continuation ? "desktop.toolsJob.openContinuationButton" : "desktop.toolsJob.resumeButton",
    );
    const secondary = actions.secondary.filter((action) => action !== "remove");
    if (primary === null && secondary.length === 0 && !error) return null;

    const secondaryButton = (action: JobAction): ReactElement | null => {
        switch (action) {
            case "stop":
                return (
                    <div key={action} className={GROUP}>
                        <Button
                            variant="outline"
                            className={BUTTON}
                            disabled={busy}
                            onClick={() => onAction("stop")}
                        >
                            {t("desktop.toolsJob.stopButton")}
                        </Button>
                        <p className="text-xs text-wafuu-sumi-light">{stopHint}</p>
                    </div>
                );
            case "force_stop":
                return (
                    <div key={action} className={GROUP}>
                        <Button
                            variant="outline"
                            className={`${BUTTON} ${destructiveOutline}`}
                            disabled={busy}
                            onClick={() => setConfirmForce(true)}
                        >
                            {t("desktop.toolsJob.forceStopButton")}
                        </Button>
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsJob.forceStopHint")}
                        </p>
                    </div>
                );
            case "rerun":
            case "restart":
                return (
                    <div key={action} className={GROUP}>
                        <Button
                            variant="outline"
                            className={BUTTON}
                            disabled={busy || rerunBlockedReason !== null}
                            onClick={() => onAction(action)}
                        >
                            {t(
                                action === "rerun"
                                    ? "desktop.toolsJob.rerunButton"
                                    : "desktop.toolsJob.restartButton",
                            )}
                        </Button>
                        {rerunBlockedReason && (
                            <p className="text-xs text-wafuu-sumi-light">{rerunBlockedReason}</p>
                        )}
                    </div>
                );
            case "resume":
                return (
                    <Button
                        key={action}
                        variant="outline"
                        className={BUTTON}
                        disabled={busy}
                        onClick={() => onAction(action)}
                    >
                        {resumeLabel}
                    </Button>
                );
            case "open_job_dir":
                return (
                    <Button
                        key={action}
                        variant="outline"
                        className={BUTTON}
                        disabled={busy}
                        onClick={() => onAction(action)}
                    >
                        {t("desktop.toolsJob.openJobDirButton")}
                    </Button>
                );
            default:
                return null;
        }
    };

    return (
        <div className="flex flex-col gap-2 max-lg:flex-row max-lg:flex-wrap max-lg:items-start max-lg:gap-x-3">
            {primary === "resume" && (
                <div className={GROUP}>
                    <Button className={BUTTON} disabled={busy} onClick={() => onAction("resume")}>
                        {resumeLabel}
                    </Button>
                    {!continuation && <p className="text-xs text-wafuu-sumi-light">{resumeHint}</p>}
                </div>
            )}
            {primary === "open_output" && (
                <Button className={BUTTON} disabled={busy} onClick={() => onAction("open_output")}>
                    {t("desktop.toolsJob.openOutputButton", { name: outputName })}
                </Button>
            )}
            {primary === "restart" && (
                <div className={GROUP}>
                    <Button
                        className={BUTTON}
                        disabled={busy || rerunBlockedReason !== null}
                        onClick={() => onAction("restart")}
                    >
                        {t("desktop.toolsJob.restartButton")}
                    </Button>
                    {(rerunBlockedReason ?? resumeBlockedReason) && (
                        <p className="text-xs text-wafuu-sumi-light">
                            {rerunBlockedReason ?? resumeBlockedReason}
                        </p>
                    )}
                </div>
            )}
            {secondary.map(secondaryButton)}
            {error && (
                <p role="alert" className="text-xs text-destructive max-lg:basis-full">
                    {t("desktop.toolsJob.actionError", { detail: error })}
                </p>
            )}
            <AlertDialog
                open={confirmForce && secondary.includes("force_stop")}
                onOpenChange={setConfirmForce}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t("desktop.toolsJob.forceStopConfirmTitle")}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("desktop.toolsJob.forceStopHint")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("desktop.toolsJob.keepButton")}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => onAction("force_stop")}>
                            {t("desktop.toolsJob.forceStopConfirmButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

/** 「記録を消す」。成果物が消えないことを、押す前と確かめるときの両方で言う。 */
export function JobRemoveButton({
    busy,
    onRemove,
}: {
    busy: boolean;
    onRemove: () => void;
}): ReactElement {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setOpen(true)}>
                {t("desktop.toolsJob.removeButton")}
            </Button>
            <AlertDialog open={open} onOpenChange={setOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t("desktop.toolsJob.removeConfirmTitle")}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("desktop.toolsJob.removeConfirmDescription")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("desktop.toolsJob.keepButton")}</AlertDialogCancel>
                        <AlertDialogAction onClick={onRemove}>
                            {t("desktop.toolsJob.removeButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
