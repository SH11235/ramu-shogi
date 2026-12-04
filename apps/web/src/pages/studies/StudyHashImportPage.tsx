import { STUDY_HIRATE_SFEN, STUDY_LIMITS, type StudyDocument } from "@shogi/app-core";
import { Button } from "@shogi/ui/components/button";
import { Input } from "@shogi/ui/components/input";
import { StaticBoardView } from "@shogi/ui/components/static-board-view";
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
                    { label: "ラム将棋", to: "/" },
                    { label: "研究ノート", to: "/studies" },
                    { label: "取り込み" },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="narrow" className="gap-4 py-4 sm:gap-6 sm:py-8">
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
                        error instanceof Error ? error.message : "棋譜を読み込めませんでした。",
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
            <PageHeading title="研究ノートに取り込む">
                {state.status === "ready" && !saved && (
                    <p className="text-xs text-wafuu-sumi-light">
                        保存を押すまでノートは作られません。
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
                    棋譜を読み込んでいます…
                </p>
            ) : (
                <div className="flex flex-col items-start gap-3">
                    <p role="alert" className="text-sm text-destructive">
                        {state.message}
                    </p>
                    <Button asChild variant="outline">
                        <Link to="/studies" replace>
                            研究ノート一覧で棋譜を貼り付ける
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
        ? "ノートの名前を入力してください。"
        : Array.from(trimmedTitle).length > STUDY_LIMITS.titleLength
          ? `ノートの名前は ${STUDY_LIMITS.titleLength} 文字までです。`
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
                        ? "研究ノートを保存できませんでした。"
                        : "保存した研究ノートを開けませんでした。",
                );
            }
        } finally {
            unsubscribe();
            attempt.current = null;
            finishSaving();
            setIsOpening(false);
        }
    };

    const { position, positionCount, moves, moveCount, scoreCount } = summary;
    const side = position.turn === "sente" ? "先手番" : "後手番";
    const startPly = (position.ply ?? 1) - 1;
    const rows = [
        {
            label: "開始局面",
            value:
                doc.startSfen === STUDY_HIRATE_SFEN ? (
                    "平手の初期局面"
                ) : startPly > 0 ? (
                    <>
                        <span className="font-mono">{startPly}</span>手目・{side}
                    </>
                ) : (
                    side
                ),
        },
        {
            label: "局面の数",
            value: (
                <>
                    <span className="font-mono">{positionCount.toLocaleString("ja-JP")}</span>局面
                </>
            ),
        },
        {
            label: "本譜",
            value: moveCount ? (
                <>
                    {moves.join(" ")}
                    {moveCount > moves.length ? " …" : ""} 全
                    <span className="font-mono">{moveCount}</span>手
                </>
            ) : (
                "なし"
            ),
        },
        {
            label: "評価値",
            value: scoreCount ? (
                <>
                    <span className="font-mono">{scoreCount.toLocaleString("ja-JP")}</span>
                    手に評価値あり
                </>
            ) : (
                "なし"
            ),
        },
    ];

    return (
        <div className="grid items-start gap-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <StaticBoardView
                position={position}
                fit={{ minCellSize: 20, maxCellSize: 40, viewportInset: 48 }}
                reserveBoardLabelSpace={false}
                handSize="compact"
                hideEmptyHandPieces
                reserveHandHeight="compact"
                className="mx-auto w-full max-w-96"
            />
            <form
                className="flex min-w-0 flex-col gap-3 sm:gap-4"
                onSubmit={(event) => {
                    event.preventDefault();
                    void save();
                }}
            >
                {saved ? (
                    <dl className="flex flex-col gap-1">
                        <dt className="text-xs text-wafuu-sumi-light">ノートの名前</dt>
                        <dd className="wrap-anywhere text-base font-medium text-wafuu-sumi">
                            {saved.title}
                        </dd>
                    </dl>
                ) : (
                    <div className="flex flex-col gap-1 sm:gap-2">
                        <label htmlFor="import-study-title" className="text-sm font-medium">
                            ノートの名前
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
                            ? "保存中…"
                            : saved
                              ? "保存したノートを開く"
                              : "研究ノートとして保存"}
                    </Button>
                    <Button asChild variant="outline">
                        <Link to="/studies" replace>
                            {saved ? "研究ノート一覧へ" : "取り込まない"}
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
