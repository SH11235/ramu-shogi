import { STUDY_LIMITS, type StudyDocument } from "@shogi/app-core";
import { Button } from "@shogi/ui/components/button";
import { Input } from "@shogi/ui/components/input";
import { StaticBoardView } from "@shogi/ui/components/static-board-view";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { createStudyFromDocument } from "../../lib/studyEntry";
import { prepareStudyHashImport, summarizeStudyHashImport } from "../../lib/studyHashImport";

type ImportState =
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; doc: StudyDocument; summary: ReturnType<typeof summarizeStudyHashImport> };

export default function StudyHashImportPage(): ReactElement {
    const href = useLocation({ select: (location) => location.href });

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
            <PageContainer width="narrow" className="gap-5 py-6 sm:gap-6 sm:py-8">
                <PageHeading title="研究ノートに取り込む">
                    <p className="text-xs text-wafuu-sumi-light">
                        外から渡された棋譜です。保存を押すまでノートは作られません。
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
        void prepareStudyHashImport(hashStart < 0 ? "" : href.slice(hashStart), {
            signal: controller.signal,
        })
            .then((doc) => {
                if (controller.signal.aborted) return;
                setState({ status: "ready", doc, summary: summarizeStudyHashImport(doc) });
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
        return <ImportForm href={href} doc={state.doc} summary={state.summary} />;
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
    summary,
}: {
    href: string;
    doc: StudyDocument;
    summary: ReturnType<typeof summarizeStudyHashImport>;
}): ReactElement {
    const router = useRouter();
    const [title, setTitle] = useState(doc.title);
    const [isSaving, setIsSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [savedId, setSavedId] = useState<string | null>(null);
    const saving = useRef(false);
    const trimmedTitle = title.trim();
    const titleError = !trimmedTitle
        ? "ノートの名前を入力してください。"
        : Array.from(trimmedTitle).length > STUDY_LIMITS.titleLength
          ? `ノートの名前は ${STUDY_LIMITS.titleLength} 文字までです。`
          : null;

    const save = async (): Promise<void> => {
        if (saving.current || titleError) return;
        saving.current = true;
        setIsSaving(true);
        setSaveError(null);
        const isCurrent = () => router.latestLocation.href === href;
        let studyId = savedId;
        try {
            if (studyId === null) {
                const result = await createStudyFromDocument(
                    { ...doc, title: trimmedTitle },
                    { importSource: "hash", shouldCreate: isCurrent },
                );
                studyId = result.studyId;
                setSavedId(studyId);
            }
            if (isCurrent()) {
                await router.navigate({
                    to: "/studies/$studyId",
                    params: { studyId },
                    replace: true,
                });
            }
        } catch {
            if (isCurrent()) {
                setSaveError(
                    studyId === null
                        ? "研究ノートを保存できませんでした。"
                        : "保存した研究ノートを開けませんでした。",
                );
            }
        } finally {
            saving.current = false;
            setIsSaving(false);
        }
    };

    const { position, positionCount, moves, moveCount, scoreCount } = summary;
    const side = position.turn === "sente" ? "先手番" : "後手番";
    const rows = [
        { label: "開始局面", value: `${(position.ply ?? 1) - 1}手目・${side}` },
        { label: "局面の数", value: `${positionCount.toLocaleString("ja-JP")}局面` },
        {
            label: "本譜",
            value: moveCount
                ? `${moves.join(" ")}${moveCount > moves.length ? " …" : ""} 全${moveCount}手`
                : "なし",
        },
        { label: "評価値", value: scoreCount ? `${scoreCount.toLocaleString("ja-JP")}手` : "なし" },
    ];

    return (
        <div className="grid items-start gap-4 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-6">
            <StaticBoardView
                position={position}
                fit={{ minCellSize: 20, maxCellSize: 26, viewportInset: 32 }}
                handSize="compact"
                hideEmptyHandPieces
                reserveHandHeight
                className="mx-auto w-full max-w-64 items-center gap-1"
            />
            <form
                className="flex min-w-0 flex-col gap-4"
                onSubmit={(event) => {
                    event.preventDefault();
                    void save();
                }}
            >
                <div className="flex flex-col gap-2">
                    <label htmlFor="import-study-title" className="text-sm font-medium">
                        ノートの名前
                    </label>
                    <Input
                        id="import-study-title"
                        value={title}
                        disabled={isSaving || savedId !== null}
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
                            className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2 py-2 sm:py-2.5"
                        >
                            <dt className="text-wafuu-sumi-light">{label}</dt>
                            <dd className="font-mono text-wafuu-sumi">{value}</dd>
                        </div>
                    ))}
                </dl>
                <div className="flex flex-wrap gap-2">
                    <Button
                        type="submit"
                        disabled={isSaving || titleError !== null}
                        className="bg-wafuu-shu text-wafuu-shu-fg hover:bg-wafuu-shu/90"
                    >
                        {isSaving
                            ? "保存中…"
                            : savedId
                              ? "保存したノートを開く"
                              : "研究ノートとして保存"}
                    </Button>
                    <Button asChild variant="outline">
                        <Link to="/studies" replace>
                            取り込まない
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
