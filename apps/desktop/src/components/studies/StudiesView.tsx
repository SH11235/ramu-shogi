/**
 * 研究ノートの一覧（Desktop）。
 *
 * この端末に保存してあるノートを新しい順に並べ、棋譜の取り込み（貼り付け・ファイル）で
 * 新しいノートを作る。保存はこの端末の中だけ（ログインとクラウド同期は未対応）。
 */

import { cn } from "@shogi/design-system";
import { formatDateTime, t } from "@shogi/i18n";
import type { StudyLocalSummary, StudySync } from "@shogi/study-client";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS, type StudyKifuSource } from "@shogi/ui";
import { BoardThumbnail } from "@shogi/ui/components/board-thumbnail";
import { ListFooterText, ListNotice } from "@shogi/ui/components/list-footer";
import { ListFrame } from "@shogi/ui/components/list-frame";
import { findTopListRow, returnToListRow } from "@shogi/ui/components/list-scroll";
import { OverlayError } from "@shogi/ui/components/overlay-notice";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { StudyImportDialog } from "@shogi/ui/components/study-workspace/StudyImportDialog";
import {
    StudyImportForm,
    type StudyImportOperation,
    StudyStartFromHirateButton,
} from "@shogi/ui/components/study-workspace/StudyImportForm";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@shogi/ui/primitives/alert-dialog";
import { Button } from "@shogi/ui/primitives/button";
import { cardVariants } from "@shogi/ui/primitives/card";
import {
    ListRow,
    ListRows,
    ListRowText,
    listRowTargetClassName,
} from "@shogi/ui/primitives/list-row";
import { createStudyFromKifuSource } from "@shogi/ui/study/entry";
import { studyErrorText } from "@shogi/ui/study/errors";
import {
    studyFirstMovesLabel,
    studyListOriginLabel,
    studyOpeningLabel,
    studyPlayersLabel,
    studyPreviewBoard,
    studyTitleRepeatsPlayers,
} from "@shogi/ui/study/view";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { getDesktopStudySync } from "../../studies/desktopStudySync";

/** 一覧を離れたときに見ていた行と、その上端の画面上の高さ。 */
export interface StudiesReturnTarget {
    studyId: string;
    viewportTop: number;
    /** 「局面を並べて作る」から離れたか。戻ったら、行ではなくそのボタンへフォーカスを移す */
    fromSetUpPosition?: boolean;
}

interface Props {
    onBackToLocal: () => void;
    /** 「局面を並べて作る」。一覧に行があれば、いちばん上に見えている行を渡す。 */
    onSetUpPosition: (returnTo?: StudiesReturnTarget) => void;
    /** 一覧の行から開いたときだけ、戻る先の行を渡す。 */
    onOpenStudy: (studyId: string, returnTo?: StudiesReturnTarget) => void;
    /** 別の画面から戻ったときに、同じ高さに出す行。 */
    returnTo?: StudiesReturnTarget;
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
    onSetUpPosition,
    onOpenStudy,
    returnTo,
    sync = getDesktopStudySync(),
}: Props): ReactElement {
    const [items, setItems] = useState<StudyLocalSummary[] | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [reloadCount, setReloadCount] = useState(0);
    const [deleteTarget, setDeleteTarget] = useState<StudyLocalSummary | null>(null);
    const restoredRow = useRef(false);
    const restoreRow = (element: HTMLElement | null): void => {
        if (!element || !returnTo || restoredRow.current) return;
        restoredRow.current = true;
        // 一覧を読む間に、別の操作へ移ったフォーカスは奪わない。
        if (element.ownerDocument.activeElement === element.ownerDocument.body) {
            returnToListRow(element, returnTo.viewportTop);
            if (returnTo.fromSetUpPosition) setUpButtonRef.current?.focus({ preventScroll: true });
        }
    };
    const setUpButtonRef = useRef<HTMLButtonElement>(null);
    const rowRefs = useRef(new Map<string, HTMLElement>());
    const setUpPosition = (): void => {
        const rows = (items ?? []).flatMap((item) => rowRefs.current.get(item.id) ?? []);
        const row = findTopListRow(rows);
        const studyId = items?.find((item) => rowRefs.current.get(item.id) === row)?.id;
        onSetUpPosition(
            row && studyId !== undefined
                ? {
                      studyId,
                      viewportTop: row.getBoundingClientRect().top,
                      fromSetUpPosition: true,
                  }
                : undefined,
        );
    };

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
    }, [sync, reloadCount]);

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
    const [isImportOpen, setIsImportOpen] = useState(false);
    const importButtonRef = useRef<HTMLButtonElement>(null);
    // 取り込みは開け閉めでフォームごと作り直されるので、貼った文と理由はここで持つ。
    const [importText, setImportText] = useState("");
    const [importError, setImportError] = useState<string | null>(null);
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
    const [importOperation, setImportOperation] = useState<StudyImportOperation | null>(null);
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
            setActionError(t("desktop.studies.deleteError"));
        });
    };

    const notation = useMoveDisplayNotation();
    const isBusy = isCreating || importOperation !== null;
    const importOptions = {
        onImport: handleImport,
        text: importText,
        onTextChange: setImportText,
        busy: isBusy,
        activeOperation: importOperation,
        onOperationChange: (operation: StudyImportOperation | null): void => {
            formBusyRef.current = operation !== null;
            setImportOperation(operation);
        },
        error: importError,
        onErrorChange: setImportError,
    };

    return (
        <div
            className={cn(
                "flex flex-1 flex-col gap-3 page-fill:min-h-0",
                items?.length === 0 && "pb-4 page-fill:overflow-y-auto page-fill:pb-0",
            )}
        >
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={onBackToLocal}>
                    {t("desktop.studies.backToLocalButton")}
                </Button>
                {/* 「（整備中）」は、研究ノートの本格実装が済んだら外す。 */}
                <h1 className={PAGE_TITLE_CLASS}>{t("desktop.studies.heading")}</h1>
                <span className="text-xs text-wafuu-sumi-light">
                    {t("desktop.studies.localStorageDescription")}
                </span>
            </div>

            {items === null && !loadError && (
                <p aria-live="polite" className="text-sm text-wafuu-sumi-light">
                    {t("common.loadingMessage")}
                </p>
            )}
            {/* 一覧を読めなくても、ノートを作る手段は残す。 */}
            {(items !== null || loadError !== null) && (
                // 研究ノートの作り方 (平手から・局面から・棋譜から) を 1 か所にまとめる。
                <div className="flex flex-wrap items-center gap-2">
                    <StudyStartFromHirateButton
                        onImport={startFromHirate}
                        onErrorChange={setActionError}
                        busy={isBusy}
                    />
                    <Button
                        ref={setUpButtonRef}
                        type="button"
                        variant="outline"
                        disabled={isBusy}
                        onClick={setUpPosition}
                    >
                        {t("study.create.setUpPositionButton")}
                    </Button>
                    {/* 0 件のときは取り込みの欄を画面に置くので、開くボタンは出さない。 */}
                    {items?.length !== 0 && (
                        <Button
                            ref={importButtonRef}
                            type="button"
                            variant="outline"
                            aria-haspopup="dialog"
                            aria-expanded={isImportOpen}
                            onClick={() => setIsImportOpen(true)}
                        >
                            {t("studiesPage.list.importButton")}
                        </Button>
                    )}
                </div>
            )}
            {items?.length === 0 && (
                <section className={cn(cardVariants(), "flex flex-col gap-3 p-4")}>
                    <h2 className={SECTION_TITLE_CLASS}>{t("desktop.studies.importHeading")}</h2>
                    <StudyImportForm
                        {...importOptions}
                        storageNote={t("desktop.studies.importStorageNote")}
                    />
                </section>
            )}
            {(items === null ? loadError !== null : items.length > 0) && (
                <ListFrame
                    footer={
                        <ListFooterText>
                            {items !== null && t("desktop.studies.count", { count: items.length })}
                        </ListFooterText>
                    }
                >
                    {items === null ? (
                        <ListNotice
                            isError
                            onRetry={() => {
                                setLoadError(null);
                                setReloadCount((count) => count + 1);
                            }}
                        >
                            {loadError}
                        </ListNotice>
                    ) : (
                        <ListRows aria-label={t("desktop.studies.heading")}>
                            {items.map((item) => {
                                const players = studyPlayersLabel(item.meta);
                                const originLabel = studyListOriginLabel(item.origin);
                                const updatedAt = formatDateTime(new Date(item.updatedAt), {
                                    year: "numeric",
                                    month: "numeric",
                                    day: "numeric",
                                    hour: "numeric",
                                    minute: "2-digit",
                                });
                                const opening = item.preview
                                    ? studyOpeningLabel(item.preview.openings)
                                    : null;
                                // 対局者名の無いノートは表題が日時だけなので、最初の手で見分けられるようにする。
                                const firstMoves =
                                    !players && item.preview
                                        ? studyFirstMovesLabel(item.preview, notation)
                                        : null;
                                return (
                                    <ListRow
                                        key={item.id}
                                        trailing={
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setDeleteTarget(item)}
                                                aria-label={t("desktop.studies.deleteLabel", {
                                                    title: item.title,
                                                    date: updatedAt,
                                                })}
                                                className="px-3 text-wafuu-sumi hover:bg-destructive/10 hover:text-destructive"
                                            >
                                                {t("common.deleteButton")}
                                            </Button>
                                        }
                                    >
                                        <button
                                            type="button"
                                            ref={(element) => {
                                                if (!element) return;
                                                rowRefs.current.set(item.id, element);
                                                if (returnTo?.studyId === item.id)
                                                    restoreRow(element);
                                                return () => {
                                                    rowRefs.current.delete(item.id);
                                                };
                                            }}
                                            onClick={(event) =>
                                                onOpenStudy(item.id, {
                                                    studyId: item.id,
                                                    viewportTop:
                                                        event.currentTarget.getBoundingClientRect()
                                                            .top,
                                                })
                                            }
                                            className={listRowTargetClassName}
                                        >
                                            <ListRowText
                                                leading={
                                                    <BoardThumbnail
                                                        board={studyPreviewBoard(item.preview)}
                                                        size={40}
                                                    />
                                                }
                                                title={<span title={item.title}>{item.title}</span>}
                                                meta={
                                                    <>
                                                        {/* 入りきらない項目は後ろから省かれるので、見分けるための手順と日時を先に出す。 */}
                                                        {firstMoves && <span>{firstMoves}</span>}
                                                        <span>
                                                            {t("desktop.studies.updatedAt", {
                                                                date: updatedAt,
                                                            })}
                                                        </span>
                                                        {opening && (
                                                            <span className="text-wafuu-sumi">
                                                                {opening}
                                                            </span>
                                                        )}
                                                        {players &&
                                                            !studyTitleRepeatsPlayers(
                                                                item.title,
                                                                item.meta,
                                                            ) && <span>{players}</span>}
                                                        <span>{progressLabel(item)}</span>
                                                        {originLabel && <span>{originLabel}</span>}
                                                    </>
                                                }
                                            />
                                        </button>
                                    </ListRow>
                                );
                            })}
                        </ListRows>
                    )}
                </ListFrame>
            )}

            <OverlayError
                message={actionError ?? (items !== null ? loadError : null)}
                onDismiss={() => {
                    setActionError(null);
                    setLoadError(null);
                }}
            />
            <StudyImportDialog
                {...importOptions}
                open={isImportOpen && items?.length !== 0}
                onOpenChange={setIsImportOpen}
                title={t("desktop.studies.importHeading")}
                returnFocusRef={importButtonRef}
            >
                <p className="text-xs text-wafuu-sumi-light">
                    {t("desktop.studies.importStorageNote")}
                </p>
            </StudyImportDialog>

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
                        <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                        <AlertDialogAction onClick={confirmDelete}>
                            {t("desktop.studies.confirmDeleteButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
