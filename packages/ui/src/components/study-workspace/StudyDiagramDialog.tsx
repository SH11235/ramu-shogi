import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../dialog";
import { Switch } from "../switch";
import { CopyIcon, DownloadIcon } from "./StudyIcons";
import {
    canCopyStudyDiagram,
    drawStudyDiagram,
    layoutStudyDiagram,
    loadStudyDiagramImages,
    type StudyDiagram,
    type StudyDiagramImages,
    studyDiagramBlob,
} from "./studyDiagram";

/** 開いたときの局面の図。開いている間に解析が進んでも、絵を変えない。 */
export interface StudyDiagramSource {
    diagram: Omit<StudyDiagram, "caption">;
    /** 評価値と最善手の 1 行。解析していない局面では null。 */
    evaluation: string | null;
    fileName: string;
}

export interface StudyImageFile {
    fileName: string;
    blob: Blob;
}

type Notice = "copied" | "copyFailed" | "createFailed";

export function StudyDiagramDialog({
    source,
    onClose,
    onSaveImage,
    returnFocusId,
}: {
    /** 図にする局面。null なら閉じている。 */
    source: StudyDiagramSource | null;
    onClose: () => void;
    /** 渡さなければ「保存」を出さない（保存できない環境）。 */
    onSaveImage?: (file: StudyImageFile) => void;
    /** 閉じたときにフォーカスを戻す要素の id。 */
    returnFocusId: string;
}): ReactElement {
    return (
        <Dialog open={source !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                className="w-[min(480px,calc(100%-24px))]"
                onCloseAutoFocus={(event) => {
                    const target = document.getElementById(returnFocusId);
                    if (!target) return;
                    event.preventDefault();
                    target.focus();
                }}
            >
                {source && <DiagramForm source={source} onSaveImage={onSaveImage} />}
            </DialogContent>
        </Dialog>
    );
}

function DiagramForm({
    source,
    onSaveImage,
}: {
    source: StudyDiagramSource;
    onSaveImage?: (file: StudyImageFile) => void;
}): ReactElement {
    const { diagram, evaluation, fileName } = source;
    const [withEvaluation, setWithEvaluation] = useState(false);
    const [images, setImages] = useState<StudyDiagramImages | null>(null);
    const [status, setStatus] = useState<"loading" | "drawn" | "failed">("loading");
    const [notice, setNotice] = useState<Notice | null>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const switchId = useId();
    const canCopy = canCopyStudyDiagram();
    // 1 行を足しても欄の高さが変わらないよう、足したときの大きさで場所を取る。
    const frame = layoutStudyDiagram({ ...diagram, caption: evaluation });

    useEffect(() => {
        let stale = false;
        loadStudyDiagramImages({ ...diagram, caption: null }).then(
            (loaded) => {
                if (!stale) setImages(loaded);
            },
            () => {
                if (!stale) setStatus("failed");
            },
        );
        return () => {
            stale = true;
        };
    }, [diagram]);
    useEffect(() => {
        if (!canvas.current || !images) return;
        const caption = withEvaluation ? evaluation : null;
        const drawn = drawStudyDiagram(canvas.current, { ...diagram, caption }, images);
        setStatus(drawn ? "drawn" : "failed");
    }, [diagram, evaluation, images, withEvaluation]);

    // 書き込みを待つ間に図を変えるか押し直したら、前の書き込みの結果は出さない。
    const latestCopy = useRef(0);
    const copy = async (): Promise<void> => {
        if (!canvas.current) return;
        setNotice(null);
        const current = ++latestCopy.current;
        const notify = (result: Notice): void => {
            if (latestCopy.current === current) setNotice(result);
        };
        try {
            // Safari は押した直後の呼び出ししか許さないので、画像ができるのを待たずに渡す。
            await navigator.clipboard.write([
                new ClipboardItem({ "image/png": studyDiagramBlob(canvas.current) }),
            ]);
            notify("copied");
        } catch {
            notify("copyFailed");
        }
    };
    const save = async (): Promise<void> => {
        if (!canvas.current || !onSaveImage) return;
        setNotice(null);
        try {
            onSaveImage({ fileName, blob: await studyDiagramBlob(canvas.current) });
        } catch {
            setNotice("createFailed");
        }
    };
    const noticeText =
        status === "failed" || notice === "createFailed"
            ? t("study.diagram.createError")
            : notice === "copied"
              ? t("study.diagram.copiedNotice")
              : notice === "copyFailed"
                ? t("study.diagram.copyError")
                : "";
    return (
        <div className="flex flex-col gap-3" data-study-diagram>
            <DialogHeader>
                <DialogTitle>{t("study.diagram.title")}</DialogTitle>
            </DialogHeader>
            <div
                className="flex w-full items-start"
                style={{ aspectRatio: `${frame.width} / ${frame.height}` }}
            >
                <canvas
                    ref={canvas}
                    role="img"
                    aria-label={t("study.diagram.previewLabel", { heading: diagram.heading })}
                    className={cn(
                        "w-full rounded-md border border-border",
                        status !== "drawn" && "invisible",
                    )}
                />
            </div>
            {evaluation !== null && (
                <div className="flex min-h-9 items-center justify-between gap-3">
                    <label htmlFor={switchId} className="text-sm text-wafuu-sumi">
                        {t("study.diagram.evaluationSwitchLabel")}
                    </label>
                    <Switch
                        id={switchId}
                        checked={withEvaluation}
                        onCheckedChange={(next) => {
                            setNotice(null);
                            latestCopy.current++;
                            setWithEvaluation(next);
                        }}
                    />
                </div>
            )}
            <p role="status" className="min-h-4 text-right text-xs text-wafuu-sumi-light">
                {noticeText}
            </p>
            <DialogFooter className="flex-row flex-wrap justify-end gap-2">
                {canCopy && (
                    <Button
                        data-usage-action="study.diagram_copy"
                        type="button"
                        className="gap-1.5"
                        variant={onSaveImage ? "outline" : "default"}
                        disabled={status !== "drawn"}
                        onClick={() => void copy()}
                    >
                        <CopyIcon />
                        {t("study.diagram.copyButton")}
                    </Button>
                )}
                {onSaveImage && (
                    <Button
                        data-usage-action="study.diagram_save"
                        type="button"
                        className="gap-1.5"
                        disabled={status !== "drawn"}
                        onClick={() => void save()}
                    >
                        <DownloadIcon />
                        {t("study.diagram.saveButton")}
                    </Button>
                )}
            </DialogFooter>
        </div>
    );
}
