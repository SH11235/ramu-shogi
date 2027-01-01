import type { NnueFormat } from "@shogi/app-core";
import type { EngineRegistration } from "@shogi/engine-tauri";
import {
    createEngineRegistryService,
    createEngineSessionService,
    createPreviewSessionService,
    createUsiEngineClient,
    detect_nnue_format,
    getLegalMoves,
    getNativeBatchParallelism,
    is_nnue_compatible,
} from "@shogi/engine-tauri";
import { t } from "@shogi/i18n";
import type {
    EngineOption,
    PlayFromPosition,
    RshogiGameBrowserSearch,
    RshogiReadGameLists,
} from "@shogi/ui";
import { EngineControlPanel, NnueLibraryDialog, NnueProvider, ShogiMatch } from "@shogi/ui";
import { engineErrorText } from "@shogi/ui/engine/errors";
import { Button } from "@shogi/ui/primitives/button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@shogi/ui/primitives/dialog";
import { createStudyFromKifuTree, openStudyFromViewerPosition } from "@shogi/ui/study/entry";
import { studyErrorText } from "@shogi/ui/study/errors";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { ActiveEngineSettingsPanel } from "./components/ActiveEngineSettingsPanel";
import { CsaGameView } from "./components/csa/CsaGameView";
import { EngineManagerPanel } from "./components/EngineManagerPanel";
import { LanguageSwitcher } from "./components/LanguageSwitcher";
import { LocalNavigationButton } from "./components/LocalNavigationButton";
import {
    type RshogiViewerListTarget,
    RshogiViewerListView,
} from "./components/rshogi-viewer/RshogiViewerListView";
import { RshogiViewerLiveView } from "./components/rshogi-viewer/RshogiViewerLiveView";
import { RshogiViewerView } from "./components/rshogi-viewer/RshogiViewerView";
import { type StudiesReturnTarget, StudiesView } from "./components/studies/StudiesView";
import { StudyPositionView } from "./components/studies/StudyPositionView";
import { StudyView } from "./components/studies/StudyView";
import {
    builtinEngineOption,
    createEngineClient,
    desktopSpeedSupport,
    nnueStorage,
} from "./platform/engineClient";
import { requestNnueFilePath } from "./platform/nnueFilePicker";
import { getDesktopStudySync } from "./studies/desktopStudySync";
import { type ToolsRuntime, ToolsRuntimeProvider } from "./tools/client";
import { isActiveKind, jobKind, jobKindView } from "./tools/jobState";
import { ToolsArea, type ToolsView } from "./tools/ToolsArea";
import { ToolsCloseGuard } from "./tools/ToolsCloseGuard";
import { NnueLibraryProvider, type NnueLibraryRenderer } from "./tools/useNnues";
import {
    settledBreakdown,
    summarizeSettled,
    type ToolsOverview,
    useToolsOverview,
} from "./tools/useToolsOverview";

const panelEngine = createEngineClient();

const registryService = createEngineRegistryService();
const previewSessionService = createPreviewSessionService();
const engineSessionService = createEngineSessionService();

// NNUE プリセット manifest.json の URL（環境変数で設定、必須）
const nnueManifestUrl = import.meta.env.VITE_NNUE_MANIFEST_URL as string;

/** ツールの設定の画面から、設定を離れずに評価関数を取り込むためのダイアログ。 */
const renderToolsNnueLibrary: NnueLibraryRenderer = ({ open, onOpenChange }) => (
    <NnueLibraryDialog
        open={open}
        onOpenChange={onOpenChange}
        manifestUrl={nnueManifestUrl}
        fallbackIconUrl="/ramu.jpeg"
        onRequestFilePath={requestNnueFilePath}
        speed={desktopSpeedSupport}
    />
);

const validateNnueHeader = async (header: Uint8Array, fileSize: number) => ({
    format: (await detect_nnue_format(header, fileSize)) as NnueFormat,
    isCompatible: await is_nnue_compatible(header, fileSize),
});

function buildEngineOptions(
    registrations: EngineRegistration[],
    native: EngineOption,
): EngineOption[] {
    const external: EngineOption[] = registrations.map((reg) => ({
        id: reg.id,
        label: reg.displayName,
        createClient: () => createUsiEngineClient({ registrationId: reg.id }),
        kind: "external" as const,
    }));
    return [native, ...external];
}

interface EngineSettingsTarget {
    registration: EngineRegistration;
    sessionId: string;
    label: string;
}

type AppMode =
    | "local"
    | "csa"
    | "rshogi-viewer-list"
    | "rshogi-viewer-detail"
    | "rshogi-viewer-live"
    | "studies"
    | "study"
    | "study-position"
    | ToolsView["mode"];

/** `tools` は、ツールの機能を使えるときのジョブの一覧。使えないときは null で、入口を出さない。 */
function AppScreens({ tools }: { tools: ToolsOverview | null }) {
    const [isInLocalMatch, setIsInLocalMatch] = useState(false);
    // 言語の切り替えはページを読み直すので、終局後の書き出していない棋譜も消える。対局中に加えて確かめる
    const [hasLocalRecord, setHasLocalRecord] = useState(false);
    const [appMode, setAppMode] = useState<AppMode>("local");
    const [rshogiViewerGameId, setRshogiViewerGameId] = useState<string | null>(null);
    const [rshogiViewerSearch, setRshogiViewerSearch] = useState<RshogiGameBrowserSearch>({});
    const [rshogiViewerReturnTo, setRshogiViewerReturnTo] = useState<RshogiViewerListTarget>();
    const [rshogiViewerLists, setRshogiViewerLists] = useState<RshogiReadGameLists>({});
    // rshogi viewer の「この局面から対局」で引き継いだ局面。ローカル対局をこの局面を読み込んだ
    // 検討の状態で開く（対局は始めない）。viewer や CSA 対局へ移るときに忘れる。
    const [playHandoff, setPlayHandoff] = useState<PlayFromPosition | null>(null);

    // 開いている研究ノート。
    const [studyId, setStudyId] = useState<string | null>(null);
    const [studiesReturnTo, setStudiesReturnTo] = useState<StudiesReturnTarget>();
    const [viewerNodeId, setViewerNodeId] = useState<string | undefined>();
    const [studyError, setStudyError] = useState<string | null>(null);
    const [toolsView, setToolsView] = useState<ToolsView>({ mode: "tools" });

    const handleOpenTools = (view: ToolsView) => {
        setPlayHandoff(null);
        setToolsView(view);
        setAppMode(view.mode);
    };

    const showStudies = () => {
        setPlayHandoff(null);
        setStudyError(null);
        setStudyId(null);
        setAppMode("studies");
    };
    const handleOpenStudies = () => {
        setStudiesReturnTo(undefined);
        showStudies();
    };

    const handleOpenStudy = (id: string, nodeId?: string) => {
        setViewerNodeId(nodeId);
        setPlayHandoff(null);
        setStudyError(null);
        setStudyId(id);
        setAppMode("study");
    };

    /** 研究ノートを作って開く。作れなかったら、理由を出す（画面はそのまま）。 */
    const openCreatedStudy = (creating: Promise<{ studyId: string; viewerNodeId?: string }>) => {
        setStudyError(null);
        creating.then(
            (created) => handleOpenStudy(created.studyId, created.viewerNodeId),
            (error: unknown) => {
                console.error("[study] 研究ノートを作れませんでした", error);
                setStudyError(t("desktop.app.createStudyError", { detail: studyErrorText(error) }));
            },
        );
    };

    const handlePlayFromPosition = (position: PlayFromPosition) => {
        setPlayHandoff(position);
        setAppMode("local");
    };

    const handleSwitchToCsa = async () => {
        try {
            const locked = await invoke<boolean>("csa_engine_lock_status");
            if (locked) {
                console.error("エンジンが使用中のため、CSA対局モードに切り替えられません。");
                return;
            }
        } catch {
            // ロック状態確認失敗時はそのまま切り替えを許可
        }
        setPlayHandoff(null);
        setAppMode("csa");
    };

    const handleSwitchToRshogiViewer = () => {
        setPlayHandoff(null);
        setRshogiViewerGameId(null);
        setRshogiViewerSearch({});
        setRshogiViewerReturnTo(undefined);
        setRshogiViewerLists({});
        setAppMode("rshogi-viewer-list");
    };

    const handleSelectRshogiGame = (target: RshogiViewerListTarget) => {
        setRshogiViewerReturnTo(target);
        setRshogiViewerGameId(target.gameId);
        setAppMode(target.live ? "rshogi-viewer-live" : "rshogi-viewer-detail");
    };

    const handleBackToRshogiList = () => {
        setRshogiViewerGameId(null);
        setAppMode("rshogi-viewer-list");
    };

    const [panelPosition, setPanelPosition] = useState<{
        label?: string;
        sfen: string;
        moves?: string[];
    }>({ label: t("desktop.app.currentPositionLabel"), sfen: "startpos", moves: [] });

    const [engineOptions, setEngineOptions] = useState<EngineOption[]>(() => [
        builtinEngineOption(1),
    ]);
    const [registrations, setRegistrations] = useState<EngineRegistration[]>([]);
    const native = engineOptions[0];
    const [openEvaluationLibrary, setOpenEvaluationLibrary] = useState<(() => void) | null>(null);
    const managerTitle = useRef<HTMLHeadingElement>(null);
    const managerTrigger = useRef<HTMLElement | null>(null);
    const [engineSettingsTarget, setEngineSettingsTarget] = useState<EngineSettingsTarget | null>(
        null,
    );

    const [storeError, setStoreError] = useState<string | null>(null);

    useEffect(() => {
        void getNativeBatchParallelism().then(
            (count) =>
                setEngineOptions((options) => [builtinEngineOption(count), ...options.slice(1)]),
            (error) => console.warn("Failed to read native CPU count:", error),
        );
    }, []);

    // Load registered engines on mount
    useEffect(() => {
        registryService
            .list()
            .then((list) => {
                setRegistrations(list);
                setEngineOptions((options) => buildEngineOptions(list, options[0]));
            })
            .catch((e) => {
                console.error("Failed to load engine registrations:", e);
                setStoreError(
                    t("desktop.app.loadEngineError", {
                        detail: engineErrorText(e),
                    }),
                );
            });
    }, []);

    const handleEnginesChange = (engines: EngineRegistration[]) => {
        setRegistrations(engines);
        setEngineOptions((options) => buildEngineOptions(engines, options[0]));
    };

    const [sessionNotReadyMessage, setSessionNotReadyMessage] = useState<string | null>(null);
    const sessionNotReadyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        const ref = sessionNotReadyTimerRef;
        return () => {
            if (ref.current) {
                clearTimeout(ref.current);
            }
        };
    }, []);

    const handleOpenEngineSettings = (info: {
        side: "sente" | "gote" | "analysis";
        engineId: string;
        sessionId: string | null;
    }) => {
        const reg = registrations.find((r) => r.id === info.engineId);
        if (!reg) return;
        if (!info.sessionId) {
            if (sessionNotReadyTimerRef.current) {
                clearTimeout(sessionNotReadyTimerRef.current);
            }
            setSessionNotReadyMessage(t("desktop.app.sessionNotReadyMessage"));
            sessionNotReadyTimerRef.current = setTimeout(() => {
                setSessionNotReadyMessage(null);
                sessionNotReadyTimerRef.current = null;
            }, 3000);
            return;
        }
        setEngineSettingsTarget({
            registration: reg,
            sessionId: info.sessionId,
            label:
                info.side === "sente"
                    ? t("desktop.app.senteEngineSettingsTitle", { engineName: reg.displayName })
                    : info.side === "gote"
                      ? t("desktop.app.goteEngineSettingsTitle", { engineName: reg.displayName })
                      : t("desktop.app.analysisEngineSettingsTitle", {
                            engineName: reg.displayName,
                        }),
        });
    };

    if (tools && appMode === toolsView.mode) {
        return (
            <NnueProvider storage={nnueStorage} validateNnueHeader={validateNnueHeader}>
                <main className="mx-auto flex max-w-[1100px] flex-col gap-3 p-4 md:px-5">
                    <NnueLibraryProvider value={renderToolsNnueLibrary}>
                        <ToolsArea
                            view={toolsView}
                            overview={tools}
                            onNavigate={handleOpenTools}
                            onBackToLocal={() => setAppMode("local")}
                        />
                    </NnueLibraryProvider>
                </main>
            </NnueProvider>
        );
    }

    const activeJobs = tools?.jobs.filter((job) => isActiveKind(jobKind(job))).length ?? 0;
    const awayJobs = summarizeSettled(tools?.awayJobs ?? []);
    const endedJobs = tools?.endedJobs ?? [];
    const endedSummary = summarizeSettled(endedJobs);
    const endedOne = endedJobs.length === 1 ? endedJobs[0] : null;

    if (appMode === "csa") {
        return (
            <NnueProvider storage={nnueStorage} validateNnueHeader={validateNnueHeader}>
                <main className="mx-auto flex max-w-[1100px] flex-col gap-3 p-4 md:px-5">
                    <CsaGameView onBackToLocal={() => setAppMode("local")} />
                </main>
            </NnueProvider>
        );
    }

    if (appMode === "rshogi-viewer-list") {
        return (
            <NnueProvider storage={nnueStorage} validateNnueHeader={validateNnueHeader}>
                <main className="mx-auto flex min-h-svh max-w-[1100px] flex-col px-4 pt-4 md:px-5 page-fill:h-dvh page-fill:overflow-hidden page-fill:pb-4">
                    <RshogiViewerListView
                        search={rshogiViewerSearch}
                        onSearchChange={(search) => {
                            setRshogiViewerReturnTo(undefined);
                            setRshogiViewerSearch(search);
                        }}
                        returnTo={rshogiViewerReturnTo}
                        lists={rshogiViewerLists}
                        onListsChange={(change) =>
                            setRshogiViewerLists((lists) => ({ ...lists, ...change }))
                        }
                        onBackToLocal={() => setAppMode("local")}
                        onSelectGame={handleSelectRshogiGame}
                    />
                </main>
            </NnueProvider>
        );
    }

    if (appMode === "rshogi-viewer-detail" && rshogiViewerGameId) {
        return (
            <NnueProvider storage={nnueStorage} validateNnueHeader={validateNnueHeader}>
                {/* 80px: 上下の余白 32px と、戻るボタンの行 36px とその下の間 12px。 */}
                <main className="mx-auto flex max-w-[1280px] flex-col gap-3 p-4 [--viewer-outside-height:80px]">
                    <RshogiViewerView
                        engineOption={native}
                        gameId={rshogiViewerGameId}
                        onBackToList={handleBackToRshogiList}
                        onBackToLocal={() => setAppMode("local")}
                        onPlayFromPosition={handlePlayFromPosition}
                        onOpenAsStudy={(game, position) =>
                            openCreatedStudy(
                                openStudyFromViewerPosition(game, position, {
                                    sync: getDesktopStudySync(),
                                }),
                            )
                        }
                    />
                    {studyError && (
                        <div className="text-xs text-destructive bg-destructive/10 p-2 rounded">
                            {studyError}
                        </div>
                    )}
                </main>
            </NnueProvider>
        );
    }

    if (appMode === "studies") {
        return (
            <NnueProvider storage={nnueStorage} validateNnueHeader={validateNnueHeader}>
                <main className="mx-auto flex min-h-svh max-w-[1100px] flex-col px-4 pt-4 md:px-5 page-fill:h-dvh page-fill:overflow-hidden page-fill:pb-4">
                    <StudiesView
                        onBackToLocal={() => setAppMode("local")}
                        onSetUpPosition={(returnTo) => {
                            setStudiesReturnTo(returnTo);
                            setAppMode("study-position");
                        }}
                        returnTo={studiesReturnTo}
                        onOpenStudy={(id, returnTo) => {
                            setStudiesReturnTo(returnTo);
                            handleOpenStudy(id);
                        }}
                    />
                </main>
            </NnueProvider>
        );
    }

    if (appMode === "study" && studyId) {
        return (
            <NnueProvider storage={nnueStorage} validateNnueHeader={validateNnueHeader}>
                {/* 研究ノートの画面は幅を使うので、ここでは幅を絞らない（中央寄せは画面側が行う）。 */}
                <main className="flex flex-col">
                    <StudyView
                        studyId={studyId}
                        viewerNodeId={viewerNodeId}
                        engineOptions={engineOptions}
                        onBackToList={showStudies}
                        onBackToLocal={() => setAppMode("local")}
                        onOpenStudy={handleOpenStudy}
                        onSetUpPosition={() => setAppMode("study-position")}
                        onPlayFromPosition={handlePlayFromPosition}
                    />
                </main>
            </NnueProvider>
        );
    }

    if (appMode === "study-position") {
        return (
            <NnueProvider storage={nnueStorage} validateNnueHeader={validateNnueHeader}>
                <main className="flex flex-col pt-4">
                    <StudyPositionView
                        engineOptions={engineOptions}
                        onOpenStudy={handleOpenStudy}
                        // ノートから来たときはそのノートへ、一覧から来たときは一覧へ戻る。
                        onCancel={() => (studyId ? handleOpenStudy(studyId) : showStudies())}
                    />
                </main>
            </NnueProvider>
        );
    }

    if (appMode === "rshogi-viewer-live" && rshogiViewerGameId) {
        return (
            <NnueProvider storage={nnueStorage} validateNnueHeader={validateNnueHeader}>
                {/* 80px: 上下の余白 32px と、戻るボタンの行 36px とその下の間 12px。 */}
                <main className="mx-auto flex max-w-[1280px] flex-col gap-3 p-4 [--viewer-outside-height:80px]">
                    <RshogiViewerLiveView
                        engineOption={native}
                        gameId={rshogiViewerGameId}
                        onBackToList={handleBackToRshogiList}
                        onBackToLocal={() => setAppMode("local")}
                        onPlayFromPosition={handlePlayFromPosition}
                    />
                </main>
            </NnueProvider>
        );
    }

    return (
        <NnueProvider storage={nnueStorage} validateNnueHeader={validateNnueHeader}>
            <main className="mx-auto flex max-w-[1600px] flex-col gap-3 md:px-5">
                <div className="flex flex-wrap justify-end gap-2 pt-2 px-1">
                    <LocalNavigationButton
                        label={t("desktop.app.studiesButton")}
                        confirmLeave={isInLocalMatch}
                        onNavigate={handleOpenStudies}
                    />
                    <LocalNavigationButton
                        label={t("desktop.app.viewerButton")}
                        confirmLeave={isInLocalMatch}
                        onNavigate={handleSwitchToRshogiViewer}
                    />
                    <LocalNavigationButton
                        label={t("desktop.app.csaButton")}
                        confirmLeave={isInLocalMatch}
                        onNavigate={handleSwitchToCsa}
                    />
                    {tools && (
                        <LocalNavigationButton
                            label={
                                activeJobs > 0
                                    ? t("desktop.toolsHome.navActiveButton", { count: activeJobs })
                                    : t("desktop.toolsHome.navButton")
                            }
                            confirmLeave={isInLocalMatch}
                            onNavigate={() => handleOpenTools({ mode: "tools" })}
                        />
                    )}
                    <LanguageSwitcher confirmLeave={hasLocalRecord} />
                </div>
                <div className="pointer-events-none fixed inset-x-4 bottom-12 z-notice ml-auto flex max-w-sm flex-col gap-2">
                    {awayJobs.count > 0 && (
                        <ToolsNotice
                            text={t("desktop.toolsHome.unseenMessage", {
                                count: awayJobs.count,
                                breakdown: settledBreakdown(awayJobs),
                            })}
                            confirmLeave={isInLocalMatch}
                            onView={() => handleOpenTools({ mode: "tools" })}
                            onDismiss={() => tools?.acknowledgeAway()}
                        />
                    )}
                    {endedJobs.length > 0 && (
                        <ToolsNotice
                            text={
                                endedOne
                                    ? t("desktop.toolsHome.endedOneMessage", {
                                          title: endedOne.title,
                                          state: t(jobKindView(jobKind(endedOne)).label),
                                      })
                                    : t("desktop.toolsHome.endedManyMessage", {
                                          count: endedSummary.count,
                                          breakdown: settledBreakdown(endedSummary),
                                      })
                            }
                            confirmLeave={isInLocalMatch}
                            onView={() =>
                                handleOpenTools(
                                    endedOne
                                        ? { mode: "tool-job", jobId: endedOne.job_id }
                                        : { mode: "tools" },
                                )
                            }
                            onDismiss={() => tools?.markSeen(endedJobs.map((job) => job.job_id))}
                        />
                    )}
                </div>
                <ShogiMatch
                    onPlayPhaseChange={(phase) => {
                        setIsInLocalMatch(phase === "playing" || phase === "paused");
                        setHasLocalRecord(
                            phase === "playing" || phase === "paused" || phase === "finished",
                        );
                    }}
                    engineOptions={engineOptions}
                    fetchLegalMoves={(sfen, moves, options) =>
                        getLegalMoves({ sfen, moves, passRights: options?.passRights })
                    }
                    isDevMode={true}
                    manifestUrl={nnueManifestUrl}
                    onRequestNnueFilePath={requestNnueFilePath}
                    allowAnalysisDuringMatch={true}
                    defaultNnuePresetKey={import.meta.env.VITE_DEFAULT_NNUE_PRESET}
                    dogSoundBaseUrl={`${import.meta.env.BASE_URL}sounds/dog/v1/`}
                    onPositionSnapshot={(snapshot) => setPanelPosition(snapshot)}
                    initialReview={playHandoff ?? undefined}
                    // 読み込んだ棋譜・編集した局面（分岐・コメントごと）を研究ノートにして、その画面へ移る。
                    onOpenAsStudy={(tree, info) =>
                        openCreatedStudy(
                            createStudyFromKifuTree(tree, info, { sync: getDesktopStudySync() }),
                        )
                    }
                    onOpenEngineManager={(openLibrary) => {
                        managerTrigger.current =
                            document.activeElement instanceof HTMLElement
                                ? document.activeElement
                                : null;
                        setOpenEvaluationLibrary(() => openLibrary);
                    }}
                    onOpenEngineSettings={handleOpenEngineSettings}
                />
                {studyError && (
                    <div className="text-xs text-destructive bg-destructive/10 p-2 rounded">
                        {studyError}
                    </div>
                )}
                {storeError && (
                    <div className="text-xs text-destructive bg-destructive/10 p-2 rounded">
                        {storeError}
                    </div>
                )}
                {sessionNotReadyMessage && (
                    <div className="text-xs text-wafuu-sumi bg-wafuu-kincha/20 p-2 rounded">
                        {sessionNotReadyMessage}
                    </div>
                )}
                <EngineControlPanel engine={panelEngine} position={panelPosition} />

                <Dialog
                    open={openEvaluationLibrary !== null}
                    onOpenChange={(open) => {
                        if (!open) setOpenEvaluationLibrary(null);
                    }}
                >
                    <DialogContent
                        className="flex w-[min(620px,calc(100%-24px))] flex-col"
                        onOpenAutoFocus={(event) => {
                            event.preventDefault();
                            managerTitle.current?.focus();
                        }}
                        onCloseAutoFocus={(event) => {
                            event.preventDefault();
                            managerTrigger.current?.focus();
                        }}
                    >
                        <DialogHeader className="flex-row items-center justify-between gap-3">
                            <DialogTitle ref={managerTitle} tabIndex={-1} className="outline-none">
                                {t("desktop.app.engineManagerTitle")}
                            </DialogTitle>
                            <DialogClose asChild>
                                <Button variant="ghost" size="sm">
                                    {t("common.closeButton")}
                                </Button>
                            </DialogClose>
                        </DialogHeader>
                        <EngineManagerPanel
                            registryService={registryService}
                            previewSessionService={previewSessionService}
                            onOpenNnueLibrary={() => {
                                managerTrigger.current = null;
                                setOpenEvaluationLibrary(null);
                                openEvaluationLibrary?.();
                            }}
                            onEnginesChange={handleEnginesChange}
                        />
                    </DialogContent>
                </Dialog>
            </main>

            {/* 起動中エンジン設定drawer */}
            <ActiveEngineSettingsPanel
                open={engineSettingsTarget !== null}
                onOpenChange={(open) => {
                    if (!open) setEngineSettingsTarget(null);
                }}
                engine={engineSettingsTarget}
                registryService={registryService}
                sessionService={engineSessionService}
            />
        </NnueProvider>
    );
}

/** 対局の画面の上に出す、ジョブの終了の知らせ。 */
function ToolsNotice({
    text,
    confirmLeave,
    onView,
    onDismiss,
}: {
    text: string;
    confirmLeave: boolean;
    onView: () => void;
    /** ジョブを見に行かずに、知らせだけを消す。 */
    onDismiss: () => void;
}) {
    return (
        <div
            role="status"
            className="pointer-events-auto mx-1 flex shadow-panel flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-wafuu-washi-warm px-3.5 py-1.5 text-sm text-wafuu-sumi"
        >
            <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-wafuu-kin shadow-indicator"
            />
            <span className="min-w-0 flex-1">{text}</span>
            <LocalNavigationButton
                label={t("desktop.toolsHome.viewJobsButton")}
                confirmLeave={confirmLeave}
                onNavigate={onView}
            />
            <Button variant="ghost" size="sm" onClick={onDismiss}>
                {t("common.closeButton")}
            </Button>
        </div>
    );
}

function AppWithTools() {
    const overview = useToolsOverview();
    return (
        <>
            <AppScreens tools={overview} />
            <ToolsCloseGuard overview={overview} />
        </>
    );
}

function App({ toolsRuntime = null }: { toolsRuntime?: ToolsRuntime | null }) {
    if (!toolsRuntime) return <AppScreens tools={null} />;
    return (
        <ToolsRuntimeProvider value={toolsRuntime}>
            <AppWithTools />
        </ToolsRuntimeProvider>
    );
}

export default App;
