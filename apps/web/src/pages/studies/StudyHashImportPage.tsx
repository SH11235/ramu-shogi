import { STUDY_HIRATE_SFEN, STUDY_LIMITS, type StudyDocument } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t, tRich } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { StaticBoardView } from "@shogi/ui/presentation/static-board-view";
import { Button } from "@shogi/ui/primitives/button";
import { formatStudyScore } from "@shogi/ui/study/view";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import {
    type ReactElement,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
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

/** 盤の 9 段のほかに、盤の枠の線が取る高さ・幅 (px)。 */
const BOARD_FRAME = 3;
const MAX_CELL = 48;
/** 駒の字が読める下限。これより小さくせず、入らない分は縦に送る。 */
const MIN_CELL = 26;
/** 盤の下に残す余白 (px)。 */
const BOARD_BOTTOM_MARGIN = 12;
/** 縦に並べたときの、盤と名前の帯の間 (gap-y-2)。 */
const STACK_GAP = 8;

/**
 * 画面の高さに収まるマスの大きさ。`room` は盤と駒台に使える高さ、`handsHeight` は今のマス `current` で
 * 駒台の 2 段が取る高さ (駒台の駒はマスの 0.8 倍なので、マスに合わせて伸び縮みする)。
 */
export function hashImportCellSize({
    room,
    width,
    handsHeight,
    current,
}: {
    room: number;
    width: number;
    handsHeight: number;
    current: number;
}): number {
    const byHeight = (room - BOARD_FRAME - handsHeight + current * 1.6) / 10.6;
    const byWidth = (width - BOARD_FRAME) / 9;
    return Math.floor(Math.max(MIN_CELL, Math.min(byHeight, byWidth, MAX_CELL)));
}

// 背の低い縦向きの画面では、説明の段落を 1 行につなげ、入らない分は省略記号にする。
const LOW_SCREEN_LINE =
    "[@media(max-height:600px)_and_(orientation:portrait)]:block [@media(max-height:600px)_and_(orientation:portrait)]:truncate [@media(max-height:600px)_and_(orientation:portrait)]:[&>p]:mr-3 [@media(max-height:600px)_and_(orientation:portrait)]:[&>p]:inline [@media(max-height:600px)_and_(orientation:portrait)]:[&>p>span]:mr-1";

type ImportState =
    | { status: "loading" }
    | { status: "error"; message: string }
    | {
          status: "ready";
          doc: StudyDocument;
          digest: string;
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
            <PageContainer
                width="standard"
                className="gap-2 py-4 max-lg:pt-3 max-lg:pb-0 lg:gap-3 landscape-phone:py-2 [@media(max-height:600px)]:pt-2"
            >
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
            {/* 背の低いスマートフォンでは、上の帯の現在地と重なる見出しを読み上げだけにして、盤に高さを使う。 */}
            <div className="[@media(max-height:600px)_and_(max-width:1023px)]:sr-only">
                <PageHeading title={t("studiesPage.import.heading")}>
                    {state.status === "ready" && !saved && (
                        // スマートフォンの幅では省き、盤と保存のボタンを 1 画面に入れる。
                        <p className="text-xs text-wafuu-sumi-light max-sm:hidden">
                            {t("studiesPage.import.saveHint")}
                        </p>
                    )}
                </PageHeading>
            </div>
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
    owner,
    saved,
    setSaved,
}: {
    href: string;
    doc: StudyDocument;
    digest: string;
    owner: string | null;
    saved: SavedHashImport | null;
    setSaved: (saved: SavedHashImport | null) => void;
}): ReactElement {
    const router = useRouter();
    const importKey = JSON.stringify([digest, owner]);
    const [title, setTitle] = useState(() => doc.title.replace(/[\r\n]+/g, " "));
    const [isOpening, setIsOpening] = useState(false);
    const isSaving = useSyncExternalStore(
        subscribePendingImports,
        () => pendingImports.get(router)?.has(importKey) ?? false,
    );
    const [saveError, setSaveError] = useState<string | null>(null);
    const attempt = useRef<AbortController | null>(null);
    useEffect(() => () => attempt.current?.abort(), []);
    // 盤の下の段と先手の駒台まで画面に入るマスの大きさを選ぶ。
    const [stack, setStack] = useState<HTMLDivElement | null>(null);
    const [boardBox, setBoardBox] = useState<HTMLDivElement | null>(null);
    const [form, setForm] = useState<HTMLFormElement | null>(null);
    const [screenProbe, setScreenProbe] = useState<HTMLDivElement | null>(null);
    const [cellSize, setCellSize] = useState<number | null>(null);
    const [measured, setMeasured] = useState(0);
    useLayoutEffect(() => {
        if (!stack || !boardBox || !form || !screenProbe) return;
        void measured;
        const current =
            cellSize ??
            Number.parseFloat(
                getComputedStyle(boardBox.firstElementChild ?? boardBox).getPropertyValue(
                    "--shogi-cell-size",
                ),
            );
        const board = boardBox.getBoundingClientRect();
        if (!Number.isFinite(current) || board.height === 0) return;
        // 縦に並べたときは、盤の下に名前とボタンの帯が続く。
        const stacked = form.getBoundingClientRect().left < board.right;
        const below = stacked ? form.offsetHeight + STACK_GAP : BOARD_BOTTOM_MARGIN;
        setCellSize(
            hashImportCellSize({
                room: screenProbe.offsetHeight - (board.top + window.scrollY) - below,
                width: stack.clientWidth,
                handsHeight: board.height - (current * 9 + BOARD_FRAME),
                current,
            }),
        );
    }, [stack, boardBox, form, screenProbe, cellSize, measured]);
    useEffect(() => {
        if (!stack || !screenProbe || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => setMeasured((count) => count + 1));
        observer.observe(stack);
        observer.observe(screenProbe);
        return () => observer.disconnect();
    }, [stack, screenProbe]);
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

    const { position, shown, branchCount, branchMoves, positionCount, moveCount, scoreCount } =
        summarizeStudyHashImport(doc, useMoveDisplayNotation());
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
    // 盤の局面から読み取れる数 (一本道の手数・局面の数) は繰り返さない。
    const totals = [
        // 途中の局面から始まる棋譜は、盤の手数から本譜の長さが分からない。
        (moveCount > shown.moveCount || (startPly > 0 && moveCount > 0)) &&
            tRich<"studiesPage.import.mainLineCount", ReactElement>(
                "studiesPage.import.mainLineCount",
                { count: moveCount, number: renderSummaryCount },
            ),
        positionCount !== moveCount + 1 &&
            tRich<"studiesPage.import.positionCount", ReactElement>(
                "studiesPage.import.positionCount",
                { count: positionCount, number: renderSummaryCount },
            ),
        // 盤の局面の評価値を隣に書いているときは、評価値があることを重ねて書かない。
        scoreCount
            ? shownScore === "" && t("studiesPage.import.scoresIncludedStatus")
            : t("studiesPage.import.scoresMissingStatus"),
    ].filter((part) => part !== false);

    const formError = (saved === null ? titleError : null) ?? saveError;
    return (
        <div className="grid items-start gap-x-4 gap-y-2 lg:grid-cols-[27.5rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-8 lg:gap-y-6 landscape-phone:grid-cols-[17.5rem_minmax(0,1fr)] landscape-phone:grid-rows-[auto_1fr]">
            {/* ブラウザーのバーの出入りで変わらない画面の高さ (svh) を測る。 */}
            <div
                ref={setScreenProbe}
                className="pointer-events-none invisible fixed top-0 left-0 h-svh w-0"
            />
            {/* 横に並べたときは名前の欄の下へ置き、盤に高さを使う。背の低いスマートフォンでは 1 行にまとめる。 */}
            <div
                className={cn(
                    "flex min-w-0 flex-col gap-1 lg:col-start-2 lg:row-start-2 landscape-phone:col-start-2 landscape-phone:row-start-2",
                    LOW_SCREEN_LINE,
                )}
            >
                <p className="flex flex-wrap items-baseline gap-x-3 text-base font-medium text-wafuu-sumi">
                    <span>
                        {shown.move !== null
                            ? tRich<"studiesPage.import.shownMove", ReactElement>(
                                  "studiesPage.import.shownMove",
                                  {
                                      count: startPly + shown.moveCount,
                                      move: shown.move,
                                      number: renderSummaryCount,
                                  },
                              )
                            : doc.startSfen === STUDY_HIRATE_SFEN
                              ? t("studiesPage.import.startPositionLabel")
                              : startPly > 0
                                ? tRich<"studiesPage.import.startPositionOnMove", ReactElement>(
                                      "studiesPage.import.startPositionOnMove",
                                      {
                                          count: startPly,
                                          side,
                                          number: renderSummaryCount,
                                      },
                                  )
                                : side}
                    </span>
                    {shownScore && <span className="font-mono text-sm">{shownScore}</span>}
                </p>
                {branchCount > 1 && (
                    <p className="flex flex-wrap gap-x-2 text-sm text-wafuu-sumi">
                        <span>
                            {tRich<"studiesPage.import.branchCount", ReactElement>(
                                "studiesPage.import.branchCount",
                                { count: branchCount, number: renderSummaryCount },
                            )}
                        </span>
                        {branchMoves.map((move) => (
                            <span key={move}>{move}</span>
                        ))}
                        {branchCount > branchMoves.length && <span>…</span>}
                    </p>
                )}
                {totals.length > 0 && (
                    <p className="text-xs text-wafuu-sumi-light">
                        {totals.map((part, index) => (
                            <span key={index}>
                                {index > 0 && "・"}
                                {part}
                            </span>
                        ))}
                    </p>
                )}
            </div>
            <div
                ref={setStack}
                className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1 landscape-phone:col-start-1 landscape-phone:row-span-2 landscape-phone:row-start-1"
            >
                <div
                    ref={setBoardBox}
                    className="max-w-full"
                    style={cellSize === null ? undefined : { width: cellSize * 9 + BOARD_FRAME }}
                >
                    <StaticBoardView
                        position={shown.position}
                        lastMove={shown.lastMove}
                        fit={{ minCellSize: 20, maxCellSize: MAX_CELL, viewportInset: 32 }}
                        cellSize={cellSize ?? undefined}
                        reserveBoardLabelSpace={false}
                        handSize="auto"
                        hideEmptyHandPieces
                        reserveHandHeight
                        className="w-full"
                    />
                </div>
            </div>
            <form
                ref={setForm}
                // 縦に並べたときは画面の下に留め、盤が入りきらなくてもボタンを見せておく。高さは中身で変えない
                // (名前は 2 行まで見せて欄の中で送り、エラーの行はいつも空けておく)。
                className="sticky bottom-0 z-10 -mx-4 flex min-w-0 flex-col gap-1 border-t border-border bg-background px-4 pt-2 pb-2 lg:static lg:z-auto lg:mx-0 lg:gap-2 lg:border-t-0 lg:bg-transparent lg:p-0 landscape-phone:static landscape-phone:z-auto landscape-phone:mx-0 landscape-phone:border-t-0 landscape-phone:bg-transparent landscape-phone:p-0"
                onSubmit={(event) => {
                    event.preventDefault();
                    void save();
                }}
            >
                <div className="relative flex flex-col gap-1 text-xs leading-4">
                    {saved ? (
                        <dl className="flex flex-col gap-1">
                            <dt className="text-wafuu-sumi-light">
                                {t("studiesPage.import.titleLabel")}
                            </dt>
                            <dd className="wrap-anywhere h-15 overflow-y-auto text-base font-medium leading-6 text-wafuu-sumi">
                                {saved.title}
                            </dd>
                        </dl>
                    ) : (
                        <>
                            <label htmlFor="import-study-title" className="font-medium">
                                {t("studiesPage.import.titleLabel")}
                            </label>
                            <textarea
                                id="import-study-title"
                                value={title}
                                rows={2}
                                disabled={isSaving || isOpening}
                                aria-invalid={titleError !== null}
                                aria-describedby={
                                    titleError ? "import-study-title-error" : undefined
                                }
                                className="h-15 w-full shrink-0 resize-none overflow-y-auto overscroll-contain rounded-md border border-input bg-background px-3 py-2 text-base leading-[1.3125rem] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm md:leading-[1.3125rem]"
                                // 名前は 1 行なので、改行は入れずに保存する。
                                onChange={(event) =>
                                    setTitle(event.target.value.replace(/[\r\n]+/g, " "))
                                }
                                onKeyDown={(event) => {
                                    // 変換を確定する Enter を isComposing で知らせないブラウザーは、keyCode 229 で見分ける。
                                    if (
                                        event.key !== "Enter" ||
                                        event.nativeEvent.isComposing ||
                                        event.keyCode === 229
                                    )
                                        return;
                                    event.preventDefault();
                                    event.currentTarget.form?.requestSubmit();
                                }}
                            />
                        </>
                    )}
                    {formError && (
                        <p
                            id="import-study-title-error"
                            role={formError === saveError ? "alert" : undefined}
                            className="absolute top-0 right-0 max-w-[78%] text-right text-destructive"
                        >
                            {formError}
                        </p>
                    )}
                </div>
                <div className="flex gap-2 max-sm:[&>*]:flex-1 max-sm:[&>*]:px-2">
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
            </form>
        </div>
    );
}
