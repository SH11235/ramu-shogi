import { STUDY_HIRATE_SFEN, STUDY_LIMITS, type StudyDocument } from "@shogi/app-core";
import { t, tRich } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { Input } from "@shogi/ui/components/input";
import { useIsMobile } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { StaticBoardView } from "@shogi/ui/components/static-board-view";
import { formatStudyScore } from "@shogi/ui/components/study-workspace/studyView";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { type ReactElement, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { useAuthSession } from "../../hooks/useAuthSession";
import { findSavedHashImport, type SavedHashImport, saveHashImport } from "../../lib/studyEntry";
import {
    prepareStudyHashImport,
    studyHashImportDigest,
    summarizeStudyHashImport,
} from "../../lib/studyHashImport";
import { ensureStudySession, getStudySync } from "../../lib/studySync";

// 同じページ内で履歴を戻ったときも、終了していない保存を待つ。
const pendingImports = new WeakMap<ReturnType<typeof useRouter>, Set<string>>();
const pendingChanges = new EventTarget();

function subscribePendingImports(listener: () => void): () => void {
    pendingChanges.addEventListener("change", listener);
    return () => pendingChanges.removeEventListener("change", listener);
}

type ImportState =
    | { status: "loading" }
    | { status: "error"; message: string }
    | {
          status: "ready";
          doc: StudyDocument;
          digest: string;
          summary: ReturnType<typeof summarizeStudyHashImport>;
      };

export default function StudyHashImportPage(): ReactElement {
    const href = useRouterState({
        select: ({ resolvedLocation, location }) =>
            resolvedLocation?.pathname.replace(/\/$/, "").toLowerCase() === "/studies/import"
                ? resolvedLocation.href
                : location.href,
    });
    const { session, isLoadingSession, sessionError } = useAuthSession();
    const owner = session?.authenticated ? session.user.id : null;
    const sessionKnown = session !== null;
    const confirmed = sessionError === null;

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.studies.label"), to: "/studies" },
                    { label: t("studiesPage.import.breadcrumbLabel") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="standard" className="gap-4 py-4 sm:gap-6 sm:py-8">
                <HashImport
                    key={JSON.stringify([href, owner])}
                    href={href}
                    owner={owner}
                    sessionKnown={sessionKnown}
                    confirmed={confirmed}
                    waitingForSession={isLoadingSession && !sessionKnown}
                />
            </PageContainer>
        </>
    );
}

function HashImport({
    href,
    owner,
    sessionKnown,
    confirmed,
    waitingForSession,
}: {
    href: string;
    owner: string | null;
    sessionKnown: boolean;
    confirmed: boolean;
    waitingForSession: boolean;
}): ReactElement {
    const [state, setState] = useState<ImportState>({ status: "loading" });
    const [saved, setSaved] = useState<SavedHashImport | null>(null);

    useEffect(() => {
        if (waitingForSession) return;
        const controller = new AbortController();
        // Router の hash はデコード済みなので、名前に含まれる区切り文字を保てる href を使う。
        const hashStart = href.indexOf("#");
        const hash = hashStart < 0 ? "" : href.slice(hashStart);
        void prepareStudyHashImport(hash, { signal: controller.signal })
            .then(async (doc) => {
                if (controller.signal.aborted) return;
                const digest = await studyHashImportDigest(hash);
                if (controller.signal.aborted) return;
                if (sessionKnown) await ensureStudySession(owner, { confirmed });
                if (controller.signal.aborted) return;
                const recovered = await findSavedHashImport(digest, owner).catch(() => null);
                if (controller.signal.aborted) return;
                setSaved(recovered);
                setState({
                    status: "ready",
                    doc,
                    digest,
                    summary: summarizeStudyHashImport(doc),
                });
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return;
                setState({
                    status: "error",
                    message:
                        error instanceof Error
                            ? error.message
                            : t("studiesPage.import.loadRecordError"),
                });
            });
        return () => controller.abort();
    }, [href, owner, sessionKnown, confirmed, waitingForSession]);

    const digest = state.status === "ready" ? state.digest : null;
    const savedId = saved?.studyId;
    useEffect(() => {
        if (digest === null || savedId === undefined) return;
        let active = true;
        const sync = getStudySync();
        const refresh = () => {
            void findSavedHashImport(digest, owner).then(
                (updated) => {
                    if (active)
                        setSaved((current) => (current?.studyId === savedId ? updated : current));
                },
                () => undefined,
            );
        };
        const unsubscribeEvents = sync.subscribeEvents((event) => {
            if ("studyId" in event && event.studyId === savedId) refresh();
        });
        const unsubscribeStatus = sync.subscribeStatus(savedId, refresh);
        return () => {
            active = false;
            unsubscribeEvents();
            unsubscribeStatus();
        };
    }, [digest, owner, savedId]);

    return (
        <>
            <PageHeading title={t("studiesPage.import.heading")}>
                {state.status === "ready" && !saved && (
                    <p className="text-xs text-wafuu-sumi-light">
                        {t("studiesPage.import.saveHint")}
                    </p>
                )}
            </PageHeading>
            {state.status === "ready" ? (
                <ImportForm
                    href={href}
                    {...state}
                    owner={owner}
                    saved={saved}
                    setSaved={setSaved}
                />
            ) : state.status === "loading" ? (
                <p role="status" className="text-sm text-wafuu-sumi-light">
                    {t("studiesPage.import.loadingRecordMessage")}
                </p>
            ) : (
                <div className="flex flex-col items-start gap-3">
                    <p role="alert" className="text-sm text-destructive">
                        {state.message}
                    </p>
                    <Button asChild variant="outline">
                        <Link to="/studies" replace>
                            {t("studiesPage.import.pasteFromListLink")}
                        </Link>
                    </Button>
                </div>
            )}
        </>
    );
}

function ImportForm({
    href,
    doc,
    digest,
    summary,
    owner,
    saved,
    setSaved,
}: {
    href: string;
    doc: StudyDocument;
    digest: string;
    summary: ReturnType<typeof summarizeStudyHashImport>;
    owner: string | null;
    saved: SavedHashImport | null;
    setSaved: (saved: SavedHashImport | null) => void;
}): ReactElement {
    const router = useRouter();
    const importKey = JSON.stringify([digest, owner]);
    const [title, setTitle] = useState(doc.title);
    const [isOpening, setIsOpening] = useState(false);
    const isSaving = useSyncExternalStore(
        subscribePendingImports,
        () => pendingImports.get(router)?.has(importKey) ?? false,
    );
    const [saveError, setSaveError] = useState<string | null>(null);
    const attempt = useRef<AbortController | null>(null);
    useEffect(() => () => attempt.current?.abort(), []);
    const trimmedTitle = title.trim();
    const titleError = !trimmedTitle
        ? t("studiesPage.import.titleRequiredError")
        : Array.from(trimmedTitle).length > STUDY_LIMITS.titleLength
          ? t("studiesPage.import.titleTooLongError", { maximum: STUDY_LIMITS.titleLength })
          : null;

    const save = async (): Promise<void> => {
        const pending = pendingImports.get(router) ?? new Set<string>();
        if (
            attempt.current ||
            pending.has(importKey) ||
            router.latestLocation.href !== href ||
            (!saved && titleError)
        )
            return;
        const controller = new AbortController();
        attempt.current = controller;
        setIsOpening(saved !== null);
        setSaveError(null);
        let saving = saved === null;
        if (saving) {
            pending.add(importKey);
            pendingImports.set(router, pending);
            pendingChanges.dispatchEvent(new Event("change"));
        }
        const finishSaving = () => {
            if (!saving) return;
            saving = false;
            pending.delete(importKey);
            pendingChanges.dispatchEvent(new Event("change"));
        };
        const isCurrent = () => !controller.signal.aborted && router.latestLocation.href === href;
        const unsubscribe = router.subscribe("onBeforeNavigate", ({ toLocation, pathChanged }) => {
            if (pathChanged || toLocation.href !== href) controller.abort();
        });
        let note = saved;
        try {
            note = saved
                ? await findSavedHashImport(digest, owner)
                : await saveHashImport(digest, owner, { ...doc, title: trimmedTitle }, isCurrent);
            if (!isCurrent()) return;
            setSaved(note);
            finishSaving();
            if (!note) return;
            setIsOpening(true);
            await router.navigate({
                to: "/studies/$studyId",
                params: { studyId: note.studyId },
                replace: true,
            });
        } catch {
            if (isCurrent()) {
                setSaveError(
                    note === null
                        ? t("studiesPage.import.saveError")
                        : t("studiesPage.import.openSavedError"),
                );
            }
        } finally {
            unsubscribe();
            attempt.current = null;
            finishSaving();
            setIsOpening(false);
        }
    };

    const { position, shown, branchCount, positionCount, moves, moveCount, scoreCount } = summary;
    const side =
        position.turn === "sente"
            ? t("studiesPage.import.senteTurnLabel")
            : t("studiesPage.import.goteTurnLabel");
    const startPly = (position.ply ?? 1) - 1;
    const renderSummaryCount = (chunks: Array<string | ReactElement>) => (
        <span key="number" className="font-mono">
            {chunks}
        </span>
    );
    const shownScore = formatStudyScore(shown.score);
    // 盤と名前の欄を横に並べる幅 (md) では持ち駒を盤に見合う大きさにし、縦に積む幅では保存の操作まで
    // 1 画面に収めるために小さくする。
    const sideBySide = !useIsMobile();
    const rows = [
        // 平手から始まる棋譜は、盤の下の手数で足りる。
        ...(doc.startSfen === STUDY_HIRATE_SFEN
            ? []
            : [
                  {
                      label: t("studiesPage.import.startPositionLabel"),
                      value:
                          startPly > 0
                              ? tRich<"studiesPage.import.startPositionOnMove", ReactElement>(
                                    "studiesPage.import.startPositionOnMove",
                                    {
                                        count: startPly,
                                        side,
                                        number: renderSummaryCount,
                                    },
                                )
                              : side,
                  },
              ]),
        {
            label: t("studiesPage.import.positionCountLabel"),
            value: tRich<"studiesPage.import.positionCount", ReactElement>(
                "studiesPage.import.positionCount",
                {
                    count: positionCount,
                    number: renderSummaryCount,
                },
            ),
        },
        {
            label: t("studiesPage.import.mainLineLabel"),
            value: moveCount ? (
                <>
                    {moves.join(" ")}
                    {moveCount > moves.length ? " …" : ""}{" "}
                    {tRich<"studiesPage.import.moveCount", ReactElement>(
                        "studiesPage.import.moveCount",
                        {
                            count: moveCount,
                            number: renderSummaryCount,
                        },
                    )}
                </>
            ) : (
                t("studiesPage.import.noMainLineStatus")
            ),
        },
        {
            label: t("studiesPage.import.scoresLabel"),
            value: scoreCount
                ? tRich<"studiesPage.import.scoreCount", ReactElement>(
                      "studiesPage.import.scoreCount",
                      {
                          count: scoreCount,
                          number: renderSummaryCount,
                      },
                  )
                : t("studiesPage.import.noScoresStatus"),
        },
    ];

    return (
        <div className="grid items-start gap-3 md:grid-cols-[27.5rem_minmax(0,1fr)] md:gap-8">
            <figure className="mx-auto flex w-full max-w-110 flex-col gap-1">
                <StaticBoardView
                    position={shown.position}
                    lastMove={shown.lastMove}
                    fit={{ minCellSize: 20, maxCellSize: 48, viewportInset: 32 }}
                    reserveBoardLabelSpace={false}
                    handSize={sideBySide ? "medium" : "compact"}
                    hideEmptyHandPieces
                    reserveHandHeight={sideBySide ? true : "compact"}
                />
                <figcaption className="flex flex-wrap items-baseline gap-x-3 text-sm text-wafuu-sumi">
                    <span>
                        {shown.move === null
                            ? t("studiesPage.import.startPositionLabel")
                            : tRich<"studiesPage.import.shownMove", ReactElement>(
                                  "studiesPage.import.shownMove",
                                  {
                                      count: startPly + shown.moveCount,
                                      move: shown.move,
                                      number: renderSummaryCount,
                                  },
                              )}
                    </span>
                    {shownScore && <span className="font-mono">{shownScore}</span>}
                    {branchCount > 1 && (
                        <span className="text-xs text-wafuu-sumi-light">
                            {tRich<"studiesPage.import.branchCount", ReactElement>(
                                "studiesPage.import.branchCount",
                                { count: branchCount, number: renderSummaryCount },
                            )}
                        </span>
                    )}
                </figcaption>
            </figure>
            <form
                className="flex min-w-0 flex-col gap-3 sm:gap-4"
                onSubmit={(event) => {
                    event.preventDefault();
                    void save();
                }}
            >
                {saved ? (
                    <dl className="flex flex-col gap-1">
                        <dt className="text-xs text-wafuu-sumi-light">
                            {t("studiesPage.import.titleLabel")}
                        </dt>
                        <dd className="wrap-anywhere text-base font-medium text-wafuu-sumi">
                            {saved.title}
                        </dd>
                    </dl>
                ) : (
                    <div className="flex flex-col gap-1 sm:gap-2">
                        <label htmlFor="import-study-title" className="text-sm font-medium">
                            {t("studiesPage.import.titleLabel")}
                        </label>
                        <Input
                            id="import-study-title"
                            value={title}
                            disabled={isSaving || isOpening}
                            aria-invalid={titleError !== null}
                            aria-describedby={titleError ? "import-study-title-error" : undefined}
                            onChange={(event) => setTitle(event.target.value)}
                        />
                        {titleError && (
                            <p id="import-study-title-error" className="text-xs text-destructive">
                                {titleError}
                            </p>
                        )}
                    </div>
                )}
                <dl className="divide-y divide-border border-y border-border text-sm">
                    {rows.map(({ label, value }) => (
                        <div
                            key={label}
                            className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2 py-1.5 sm:py-2.5"
                        >
                            <dt className="text-wafuu-sumi-light">{label}</dt>
                            <dd className="text-wafuu-sumi">{value}</dd>
                        </div>
                    ))}
                </dl>
                <div className="flex flex-wrap gap-2">
                    <Button
                        type="submit"
                        disabled={isSaving || isOpening || (saved === null && titleError !== null)}
                    >
                        {isSaving
                            ? t("studiesPage.import.savingMessage")
                            : saved
                              ? t("studiesPage.import.openSavedButton")
                              : t("studiesPage.import.saveButton")}
                    </Button>
                    <Button asChild variant="outline">
                        <Link to="/studies" replace>
                            {saved
                                ? t("studiesPage.import.listLink")
                                : t("studiesPage.import.discardButton")}
                        </Link>
                    </Button>
                </div>
                {saveError && (
                    <p role="alert" className="text-sm text-destructive">
                        {saveError}
                    </p>
                )}
            </form>
        </div>
    );
}
