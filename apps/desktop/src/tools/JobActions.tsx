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

interface JobActionsProps {
    actions: JobActionSet;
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
    const secondary = actions.secondary.filter((action) => action !== "remove");
    if (primary === null && secondary.length === 0 && !error) return null;

    const secondaryButton = (action: JobAction): ReactElement | null => {
        switch (action) {
            case "stop":
                return (
                    <div key={action} className="flex flex-col gap-2">
                        <Button
                            variant="outline"
                            className="w-full"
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
                    <div key={action} className="flex flex-col gap-2">
                        <Button
                            variant="outline"
                            className={`w-full ${destructiveOutline}`}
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
                    <div key={action} className="flex flex-col gap-2">
                        <Button
                            variant="outline"
                            className="w-full"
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
            case "open_job_dir":
                return (
                    <Button
                        key={action}
                        variant="outline"
                        className="w-full"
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
        <div className="flex flex-col gap-2">
            {primary === "resume" && (
                <>
                    <Button className="w-full" disabled={busy} onClick={() => onAction("resume")}>
                        {t("desktop.toolsJob.resumeButton")}
                    </Button>
                    <p className="text-xs text-wafuu-sumi-light">
                        {t("desktop.toolsJob.resumeHint")}
                    </p>
                </>
            )}
            {primary === "open_output" && (
                <Button className="w-full" disabled={busy} onClick={() => onAction("open_output")}>
                    {t("desktop.toolsJob.openOutputButton", { name: outputName })}
                </Button>
            )}
            {primary === "restart" && (
                <>
                    <Button
                        className="w-full"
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
                </>
            )}
            {secondary.map(secondaryButton)}
            {error && (
                <p role="alert" className="text-xs text-destructive">
                    {t("desktop.toolsJob.actionError", { detail: error })}
                </p>
            )}
            <AlertDialog open={confirmForce} onOpenChange={setConfirmForce}>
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
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground"
                            onClick={() => onAction("force_stop")}
                        >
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
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground"
                            onClick={onRemove}
                        >
                            {t("desktop.toolsJob.removeButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
