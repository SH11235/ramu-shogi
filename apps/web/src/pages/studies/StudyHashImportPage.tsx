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
import { createStudyFromDocument } from "../../lib/studyEntry";
import { prepareStudyHashImport, summarizeStudyHashImport } from "../../lib/studyHashImport";
import {
    readStudyHashImportState,
    studyHashImportKey,
    subscribeStudyHashImportState,
    writeStudyHashImportState,
} from "../../lib/studyHashImportSession";

type ImportState =
    | { status: "loading" }
    | { status: "error"; message: string }
    | {
          status: "ready";
          doc: StudyDocument;
          storageKey: string;
          summary: ReturnType<typeof summarizeStudyHashImport>;
      };

export default function StudyHashImportPage(): ReactElement {
    const href = useRouterState({
        select: ({ resolvedLocation, location }) =>
            resolvedLocation?.pathname.replace(/\/$/, "") === "/studies/import"
                ? resolvedLocation.href
                : location.href,
    });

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
                <PageHeading title="研究ノートに取り込む">
                    <p className="text-xs text-wafuu-sumi-light">
                        保存を押すまでノートは作られません。
                    </p>
                </PageHeading>
                <HashImport key={href} href={href} />
            </PageContainer>
        </>
    );
}

function HashImport({ href }: { href: string }): ReactElement {
    const [state, setState] = useState<ImportState>({ status: "loading" });

    useEffect(() => {
        const controller = new AbortController();
        // Router の hash はデコード済みなので、名前に含まれる区切り文字を保てる href を使う。
        const hashStart = href.indexOf("#");
        const hash = hashStart < 0 ? "" : href.slice(hashStart);
        void prepareStudyHashImport(hash, { signal: controller.signal })
            .then(async (doc) => {
                if (controller.signal.aborted) return;
                const storageKey = await studyHashImportKey(hash);
                if (controller.signal.aborted) return;
                setState({
                    status: "ready",
                    doc,
                    storageKey,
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
    }, [href]);

    if (state.status === "ready") {
        return <ImportForm href={href} {...state} />;
    }
    if (state.status === "loading") {
        return (
            <p role="status" className="text-sm text-wafuu-sumi-light">
                棋譜を読み込んでいます…
            </p>
        );
    }
    return (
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
    );
}

function ImportForm({
    href,
    doc,
    storageKey,
    summary,
}: {
    href: string;
    doc: StudyDocument;
    storageKey: string;
    summary: ReturnType<typeof summarizeStudyHashImport>;
}): ReactElement {
    const router = useRouter();
    const [title, setTitle] = useState(doc.title);
    const [isOpening, setIsOpening] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const opening = useRef(false);
    const readState = () => readStudyHashImportState(storageKey);
    const savedState = useSyncExternalStore(subscribeStudyHashImportState, readState);
    const isSaving = savedState === "saving";
    const saved = readSavedNote(savedState);
    const trimmedTitle = title.trim();
    const titleError = !trimmedTitle
        ? "ノートの名前を入力してください。"
        : Array.from(trimmedTitle).length > STUDY_LIMITS.titleLength
          ? `ノートの名前は ${STUDY_LIMITS.titleLength} 文字までです。`
          : null;

    const save = async (): Promise<void> => {
        const state = readState();
        const latest = router.latestLocation;
        if (opening.current || state === "saving" || latest.href !== href) return;
        let studyId = readSavedNote(state)?.studyId;
        if (studyId === undefined && titleError) return;
        opening.current = true;
        setIsOpening(true);
        setSaveError(null);
        let leftImport = false;
        const isCurrent = () => !leftImport && router.latestLocation.href === href;
        const unsubscribe = router.subscribe("onBeforeNavigate", ({ toLocation, pathChanged }) => {
            if (pathChanged || toLocation.href !== href) leftImport = true;
        });
        try {
            if (studyId === undefined) {
                writeStudyHashImportState(storageKey, "saving");
                const result = await createStudyFromDocument(
                    { ...doc, title: trimmedTitle },
                    { importSource: "hash", shouldCreate: isCurrent },
                );
                studyId = result.studyId;
                writeStudyHashImportState(
                    storageKey,
                    JSON.stringify({ studyId, title: trimmedTitle }),
                );
            }
            if (isCurrent()) {
                await router.navigate({
                    to: "/studies/$studyId",
                    params: { studyId },
                    replace: true,
                });
            }
        } catch {
            if (studyId === undefined) writeStudyHashImportState(storageKey, null);
            if (router.latestLocation.href === href) {
                setSaveError(
                    studyId === undefined
                        ? "研究ノートを保存できませんでした。"
                        : "保存した研究ノートを開けませんでした。",
                );
            }
        } finally {
            unsubscribe();
            opening.current = false;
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
                <div className="flex flex-col gap-1 sm:gap-2">
                    <label htmlFor="import-study-title" className="text-sm font-medium">
                        ノートの名前
                    </label>
                    <Input
                        id="import-study-title"
                        value={saved?.title ?? title}
                        disabled={isSaving || isOpening}
                        readOnly={saved !== null}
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

function readSavedNote(state: string | null): { studyId: string; title: string } | null {
    if (state === null || state === "saving") return null;
    try {
        const value = JSON.parse(state);
        return typeof value?.studyId === "string" && typeof value?.title === "string"
            ? value
            : null;
    } catch {
        return null;
    }
}
