import { STUDY_HIRATE_SFEN, STUDY_LIMITS, type StudyDocument } from "@shogi/app-core";
import { t, tRich } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { StaticBoardView } from "@shogi/ui/components/static-board-view";
import { formatStudyScore } from "@shogi/ui/components/study-workspace/studyView";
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
const STACKED_MAX_CELL = 48;
/** 駒の字が読める下限。これより小さくせず、入らない分は縦に送る。 */
const STACKED_MIN_CELL = 26;
/** 保存のボタンの下に残す余白 (px)。 */
const STACKED_BOTTOM_MARGIN = 12;

function fitTitleField(field: HTMLTextAreaElement): void {
    const border = field.offsetHeight - field.clientHeight;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + border}px`;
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
            <PageContainer width="standard" className="gap-3 py-4 sm:gap-6 sm:py-8">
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
                    // スマートフォンの幅では省き、盤と保存のボタンを 1 画面に入れる。
                    <p className="text-xs text-wafuu-sumi-light max-sm:hidden">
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
    const [title, setTitle] = useState(() => doc.title.replace(/[\r\n]+/g, " "));
    const [isOpening, setIsOpening] = useState(false);
    const isSaving = useSyncExternalStore(
        subscribePendingImports,
        () => pendingImports.get(router)?.has(importKey) ?? false,
    );
    const [saveError, setSaveError] = useState<string | null>(null);
    const attempt = useRef<AbortController | null>(null);
    useEffect(() => () => attempt.current?.abort(), []);
    // 名前の欄の高さを、折り返した名前の行数に合わせる (欄の中でスクロールさせず、全文を見せる)。
    const [titleField, setTitleField] = useState<HTMLTextAreaElement | null>(null);
    useLayoutEffect(() => {
        if (!titleField) return;
        const fit = () => fitTitleField(titleField);
        fit();
        if (typeof ResizeObserver === "undefined") return;
        let width: number | null = null;
        let frame = 0;
        const observer = new ResizeObserver(([entry]) => {
            // 高さを書き換えた通知では測り直さない (幅が同じなら折り返しは変わらない)。
            if (entry.contentRect.width === width) return;
            width = entry.contentRect.width;
            // 通知の中で高さを書き換えると、同じ描画の中で通知し直せずブラウザーが警告を出す。
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(fit);
        });
        observer.observe(titleField);
        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
        };
        // title は処理の中で読まないが、名前が変わるたびに高さを合わせ直す。
    }, [titleField, title]);
    // 縦に並べる幅では、盤から保存のボタンまでが 1 画面に入るマスの大きさを選ぶ (null は幅だけで決める)。
    const [stack, setStack] = useState<HTMLDivElement | null>(null);
    const [boardBox, setBoardBox] = useState<HTMLDivElement | null>(null);
    const [form, setForm] = useState<HTMLFormElement | null>(null);
    const [screenProbe, setScreenProbe] = useState<HTMLDivElement | null>(null);
    const [stackedCell, setStackedCell] = useState<number | null>(null);
    const [measured, setMeasured] = useState(0);
    useLayoutEffect(() => {
        if (!stack || !boardBox || !form || !screenProbe) return;
        void measured;
        if (typeof window.matchMedia !== "function") return;
        if (window.matchMedia("(min-width: 64rem)").matches) {
            setStackedCell(null);
            return;
        }
        const current =
            stackedCell ??
            Number.parseFloat(
                getComputedStyle(boardBox.firstElementChild ?? boardBox).getPropertyValue(
                    "--shogi-cell-size",
                ),
            );
        if (!Number.isFinite(current)) return;
        // 幅が変わった直後は名前の欄の高さ合わせがまだ走っていないので、測る前に合わせる。
        if (titleField) fitTitleField(titleField);
        const boardHeight = boardBox.offsetHeight;
        // 盤の 9 段と枠のほかに、駒台の段が取る高さ。駒台の駒はマスの 0.8 倍なので、マスに合わせて伸び縮みする。
        const handsHeight = boardHeight - (current * 9 + BOARD_FRAME);
        const belowBoard = form.getBoundingClientRect().bottom + window.scrollY - boardHeight;
        const room = screenProbe.offsetHeight - belowBoard - STACKED_BOTTOM_MARGIN;
        const byHeight = (room - BOARD_FRAME - handsHeight + current * 1.6) / 10.6;
        const byWidth = (stack.clientWidth - BOARD_FRAME) / 9;
        setStackedCell(
            Math.floor(Math.max(STACKED_MIN_CELL, Math.min(byHeight, byWidth, STACKED_MAX_CELL))),
        );
    }, [stack, boardBox, form, screenProbe, titleField, stackedCell, measured]);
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
        summary;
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

    return (
        <div className="grid items-start gap-2 sm:gap-3 lg:grid-cols-[27.5rem_minmax(0,1fr)] lg:gap-8">
            {/* ブラウザーのバーの出入りで変わらない画面の高さ (svh) を測る。 */}
            <div
                ref={setScreenProbe}
                className="pointer-events-none invisible fixed top-0 left-0 h-svh w-0"
            />
            {/* 盤の説明は盤の上に置く (横に並べたとき、名前の欄の列と上端がそろう)。 */}
            <div ref={setStack} className="flex min-w-0 flex-col gap-2">
                <div className="flex flex-col gap-1">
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
                    ref={setBoardBox}
                    className="max-w-full lg:max-w-110"
                    style={
                        stackedCell === null ? undefined : { width: stackedCell * 9 + BOARD_FRAME }
                    }
                >
                    <StaticBoardView
                        position={shown.position}
                        lastMove={shown.lastMove}
                        fit={{ minCellSize: 20, maxCellSize: STACKED_MAX_CELL, viewportInset: 32 }}
                        cellSize={stackedCell ?? undefined}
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
                className="flex min-w-0 flex-col gap-2 sm:gap-4"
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
                        <textarea
                            id="import-study-title"
                            value={title}
                            ref={setTitleField}
                            rows={1}
                            disabled={isSaving || isOpening}
                            aria-invalid={titleError !== null}
                            aria-describedby={titleError ? "import-study-title-error" : undefined}
                            // 長い名前も全部見えるよう折り返す。名前は 1 行なので、改行は入れずに保存する。
                            className="min-h-10 w-full resize-none overflow-hidden rounded-md border border-input bg-transparent px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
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
                        {titleError && (
                            <p id="import-study-title-error" className="text-xs text-destructive">
                                {titleError}
                            </p>
                        )}
                    </div>
                )}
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
