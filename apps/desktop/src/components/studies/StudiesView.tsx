import { formatDateTime, t } from "@shogi/i18n";
/**
 * 研究ノートの一覧（Desktop）。
 *
 * この端末に保存してあるノートを新しい順に並べ、棋譜の取り込み（貼り付け・ファイル）で
 * 新しいノートを作る。保存はこの端末の中だけ（ログインとクラウド同期は未対応）。
 */

import { cn } from "@shogi/design-system";
import type { StudyLocalSummary, StudySync } from "@shogi/study-client";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@shogi/ui/components/alert-dialog";
import { BoardThumbnail } from "@shogi/ui/components/board-thumbnail";
import { Button } from "@shogi/ui/components/button";
import { cardVariants } from "@shogi/ui/components/card";
import {
    StudyImportForm,
    StudyStartFromHirateButton,
} from "@shogi/ui/components/study-workspace/StudyImportForm";
import { createStudyFromKifuSource } from "@shogi/ui/components/study-workspace/studyEntry";
import { studyErrorText } from "@shogi/ui/components/study-workspace/studyErrorText";
import type { StudyKifuSource } from "@shogi/ui/components/study-workspace/studyImport";
import {
    studyOpeningLabel,
    studyOriginLabel,
    studyPlayersLabel,
    studyPreviewBoard,
    studyTitleRepeatsPlayers,
} from "@shogi/ui/components/study-workspace/studyView";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { getDesktopStudySync } from "../../studies/desktopStudySync";

interface Props {
    onBackToLocal: () => void;
    onOpenStudy: (studyId: string) => void;
    /** 同期エンジンの差し替え（テスト用）。省略時はアプリのもの。 */
    sync?: StudySync;
}

function progressLabel(item: StudyLocalSummary): string {
    if (item.resultCount <= 0) return t("desktop.studies.notAnalyzedStatus");
    if (item.resultCount >= item.nodeCount) return t("desktop.studies.analyzedStatus");
    return t("desktop.studies.analysisProgress", {
        analyzed: item.resultCount,
        total: item.nodeCount,
    });
}

export function StudiesView({
    onBackToLocal,
    onOpenStudy,
    sync = getDesktopStudySync(),
}: Props): ReactElement {
    const [items, setItems] = useState<StudyLocalSummary[] | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<StudyLocalSummary | null>(null);

    useEffect(() => {
        let cancelled = false;
        const reload = (): void => {
            sync.listLocal().then(
                (list) => {
                    if (cancelled) return;
                    setItems([...list].sort((a, b) => b.updatedAt - a.updatedAt));
                    setLoadError(null);
                },
                (error: unknown) => {
                    if (cancelled) return;
                    setLoadError(studyErrorText(error));
                },
            );
        };
        reload();
        // ノートが増えた・変わった・消えたら、並べ直す。
        const unsubscribe = sync.subscribeEvents(() => reload());
        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, [sync]);

    // 棋譜のファイルを読み始めてから保存し終えるまでは、ほかの作り方（平手から）を断る
    // （両方が保存され、終わった順に開くノートが切り替わらないように）。
    const busyRef = useRef(false);
    const mountedRef = useRef(true);
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);
    const [isCreating, setIsCreating] = useState(false);
    const handleImport = async (source: StudyKifuSource): Promise<void> => {
        if (busyRef.current) throw new Error(t("desktop.studies.importInProgressError"));
        busyRef.current = true;
        setIsCreating(true);
        try {
            const { studyId } = await createStudyFromKifuSource(source, { sync });
            // 保存を待つ間に一覧から別の画面へ移っていたら、そこから動かさない。
            if (mountedRef.current) onOpenStudy(studyId);
        } finally {
            busyRef.current = false;
            setIsCreating(false);
        }
    };
    // フォームはファイルを読み始めた時点から取り込み中になる（保存はまだ始まっていない）。
    const formBusyRef = useRef(false);
    const [formBusy, setFormBusy] = useState(false);
    const startFromHirate = (source: StudyKifuSource): Promise<void> =>
        formBusyRef.current
            ? Promise.reject(new Error(t("desktop.studies.readingFileError")))
            : handleImport(source);

    const confirmDelete = (): void => {
        const target = deleteTarget;
        setDeleteTarget(null);
        if (!target) return;
        sync.deleteStudy(target.id).catch((error: unknown) => {
            console.error("[study] ノートを削除できませんでした", error);
            setLoadError(t("desktop.studies.deleteError"));
        });
    };

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={onBackToLocal}>
                    {t("desktop.studies.backToLocalButton")}
                </Button>
                {/* 「（整備中）」は、研究ノートの本格実装が済んだら外す。 */}
                <h1 className="text-sm font-semibold text-wafuu-sumi">
                    {t("desktop.studies.heading")}
                </h1>
                <span className="text-xs text-wafuu-sumi-light">
                    {t("desktop.studies.localStorageDescription")}
                </span>
            </div>

            <section className={cn(cardVariants(), "flex flex-col gap-3 p-4")}>
                <h2 className="text-base font-semibold text-wafuu-sumi">
                    {t("desktop.studies.boardHeading")}
                </h2>
                <p className="text-sm text-wafuu-sumi-light">
                    {t("desktop.studies.boardDescription")}
                </p>
                <StudyStartFromHirateButton
                    onImport={startFromHirate}
                    busy={isCreating || formBusy}
                    className="sm:self-start"
                />
            </section>

            <section className={cn(cardVariants(), "flex flex-col gap-3 p-4")}>
                <h2 className="text-base font-semibold text-wafuu-sumi">
                    {t("desktop.studies.importHeading")}
                </h2>
                <p className="text-sm text-wafuu-sumi-light">
                    {t("desktop.studies.importDescription")}
                </p>
                <StudyImportForm
                    onImport={handleImport}
                    busy={isCreating}
                    onOperationChange={(operation) => {
                        const busy = operation !== null;
                        formBusyRef.current = busy;
                        setFormBusy(busy);
                    }}
                    storageNote={t("desktop.studies.importStorageNote")}
                />
            </section>

            {loadError && (
                <p role="alert" className="text-sm text-destructive">
                    {loadError}
                </p>
            )}
            {items === null && !loadError && (
                <p aria-live="polite" className="text-sm text-wafuu-sumi-light">
                    {t("common.loadingMessage")}
                </p>
            )}
            {items !== null && items.length > 0 && (
                <>
                    <p className="text-xs text-wafuu-sumi-light">
                        {t("desktop.studies.count", { count: items.length })}
                    </p>
                    <ul className="grid gap-3">
                        {items.map((item) => {
                            const players = studyPlayersLabel(item.meta);
                            const opening = item.preview
                                ? studyOpeningLabel(item.preview.openings)
                                : null;
                            return (
                                <li
                                    key={item.id}
                                    className={cn(
                                        cardVariants({ elevation: "raised", interactive: true }),
                                        "flex items-stretch gap-2 pr-2",
                                    )}
                                >
                                    <button
                                        type="button"
                                        onClick={() => onOpenStudy(item.id)}
                                        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <BoardThumbnail
                                            board={studyPreviewBoard(item.preview)}
                                            size={56}
                                        />
                                        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                                            <span className="truncate text-base font-semibold text-wafuu-sumi">
                                                {item.title}
                                            </span>
                                            {/* 表題と同じ対局者名は、表題が切れる狭い幅でだけ出す。 */}
                                            {players && (
                                                <span
                                                    className={cn(
                                                        "truncate text-sm text-wafuu-sumi-light",
                                                        studyTitleRepeatsPlayers(
                                                            item.title,
                                                            item.meta,
                                                        ) && "sm:hidden",
                                                    )}
                                                >
                                                    {players}
                                                </span>
                                            )}
                                            <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-wafuu-sumi-light">
                                                {opening && (
                                                    <span className="text-wafuu-sumi">
                                                        {opening}
                                                    </span>
                                                )}
                                                <span>{studyOriginLabel(item.origin)}</span>
                                                <span>{progressLabel(item)}</span>
                                                <span>
                                                    {t("desktop.studies.updatedAt", {
                                                        date: formatDateTime(
                                                            new Date(item.updatedAt),
                                                            {
                                                                year: "numeric",
                                                                month: "numeric",
                                                                day: "numeric",
                                                                hour: "numeric",
                                                                minute: "2-digit",
                                                                second: "2-digit",
                                                            },
                                                        ),
                                                    })}
                                                </span>
                                            </span>
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setDeleteTarget(item)}
                                        aria-label={t("desktop.studies.deleteLabel", {
                                            title: item.title,
                                        })}
                                        className="min-h-10 shrink-0 self-center rounded-md px-3 text-xs text-wafuu-sumi-light transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        {t("common.deleteButton")}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}

            <AlertDialog
                open={deleteTarget !== null}
                onOpenChange={(open) => {
                    if (!open) setDeleteTarget(null);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("desktop.studies.deleteTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("desktop.studies.deleteDescription", {
                                title: deleteTarget?.title ?? "",
                            })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("common.cancelButton")}</AlertDialogCancel>
                        <AlertDialogAction onClick={confirmDelete}>
                            {t("desktop.studies.confirmDeleteButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
