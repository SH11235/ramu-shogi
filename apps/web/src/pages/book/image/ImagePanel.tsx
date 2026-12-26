import {
    type BoardCorners,
    type BoardReading,
    type BoardReadResult,
    createBoardReader,
} from "@shogi/board-reader";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { useEffect, useRef, useState } from "react";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import {
    Alternatives,
    EditorSheet,
    Hands,
    PositionFooter,
    secondary,
    Turn,
} from "./PositionControls";
import { ReviewRows } from "./ReviewRows";
import { type Draft, inspect, readDraft, reverseDraft, type Settings } from "./reading";
import { SimilarBoards } from "./SimilarBoards";
import { SourceImage } from "./SourceImage";
import { useEditorBoard } from "./useEditorBoard";
import { usePosition } from "./usePosition";

interface Scanned {
    draft: Draft;
    reading: BoardReading;
    total: number;
}
function useReading(file: Blob) {
    const [request, read] = useState<{ corners?: BoardCorners }>({});
    const [scan, setScan] = useState<Scanned>();
    const [failure, setFailure] = useState<Extract<BoardReadResult, { ok: false }>["reason"]>();
    const [busy, setBusy] = useState(true);
    const reader = useRef<ReturnType<typeof createBoardReader> | null>(null);
    useEffect(() => {
        const local = createBoardReader();
        reader.current = local;
        return () => {
            local.dispose();
        };
    }, [file]);
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setFailure(undefined);
        reader.current?.read(file, { ...request, signal }).then(
            (result) => {
                if (signal.aborted) return;
                setBusy(false);
                if (!result.ok) {
                    setFailure(result.reason);
                    return;
                }
                const { reading } = result;
                setScan((previous) => {
                    const draft = readDraft(reading.squares);
                    draft.manual = previous?.draft.manual ?? {};
                    return {
                        reading,
                        total: draft.queue.length,
                        draft: previous?.draft.reversed ? reverseDraft(draft) : draft,
                    };
                });
            },
            () => {
                if (!signal.aborted) {
                    setBusy(false);
                    setFailure("unavailable");
                }
            },
        );
        return () => controller.abort();
    }, [file, request]);
    return {
        scan,
        setScan,
        read: (request: { corners?: BoardCorners }) => {
            setBusy(true);
            read(request);
        },
        busy,
        failure,
        corners: request.corners ?? scan?.reading.corners,
    };
}

const noMarks: number[] = [];
function ReadingBoard({ busy }: { busy: boolean }) {
    const { current } = useBookViewer();
    useEditorBoard(current.sfen, noMarks, null, busy, busy ? readingOverlay : null);
    return null;
}
const readingOverlay = <ReadingStatus />;
function ReadingStatus() {
    return (
        <div className="absolute inset-0 flex items-center justify-center">
            <div
                role="status"
                className="flex items-center gap-2 rounded-md bg-background px-3 py-2 text-sm text-wafuu-sumi"
            >
                <Spinner size="sm" className="text-wafuu-sumi" />
                {t("bookPage.image.reading")}
            </div>
        </div>
    );
}
function Review({
    busy,
    scan,
    setDraft,
    src,
    source,
}: {
    busy: boolean;
    scan: Scanned;
    setDraft: (d: Draft) => void;
    src: string;
    source: React.ReactNode;
}) {
    const { layout, book, actions } = useBookViewer();
    const { draft, reading, total } = scan;
    const result = usePosition(book, draft);
    const scroll = useRef<HTMLDivElement>(null);
    const rows = useRef<HTMLDivElement>(null);
    useEditorBoard(
        result.key,
        draft.queue,
        (square) => {
            setDraft(inspect(draft, square));
            const container = scroll.current;
            const top = rows.current?.offsetTop ?? 0;
            if (
                container &&
                (container.scrollTop > top ||
                    container.scrollTop + container.clientHeight <
                        top + (rows.current?.clientHeight ?? 0))
            )
                container.scrollTop = top;
        },
        busy,
        busy ? readingOverlay : null,
    );
    const controls = {
        result,
        change: (changes: Partial<Settings>) =>
            setDraft({ ...draft, manual: { ...draft.manual, ...changes } }),
    };
    const phone = layout.kind === "phone";
    const review = (
        <div inert={busy}>
            <ReviewRows
                draft={draft}
                setDraft={setDraft}
                corners={reading.corners}
                src={src}
                phone={phone}
                warning={reading.needsCheck || total > 16}
                total={total}
            />
        </div>
    );
    return (
        <Panel
            title={t("bookPage.give.image")}
            onClose={() => actions.setPanel("moves")}
            scroll={false}
            footer={<PositionFooter result={result} from="image" busy={busy} />}
        >
            <div
                ref={scroll}
                data-kifu-scroll=""
                className={cn(
                    "relative min-h-0 flex-1 overflow-y-auto px-2 md:px-0",
                    layout.pageHeight === layout.h && "overscroll-y-contain",
                )}
            >
                {layout.kind === "middle" && source}
                <div ref={rows}>
                    {!phone && review}
                    <div className="flex items-center gap-2 py-1">
                        {phone && source}
                        <Turn {...controls} />
                    </div>
                    {phone && review}
                </div>
                <Alternatives {...controls} />
                {phone ? (
                    <div className="grid py-1">
                        <EditorSheet label={t("bookPage.image.hands")}>
                            <Hands {...controls} />
                        </EditorSheet>
                    </div>
                ) : (
                    <Hands {...controls} />
                )}
                {!busy && !result.line && <SimilarBoards board={result.board} />}
            </div>
        </Panel>
    );
}

function ImageSession({ file, src, replace }: { file: File; src: string; replace: () => void }) {
    const { layout, actions } = useBookViewer();
    const { scan, setScan, read, busy, failure, corners } = useReading(file);
    const { kind } = layout;
    const split = kind === "wide" || kind === "tall";
    const phone = kind === "phone";
    function setDraft(draft: Draft) {
        if (scan) setScan({ ...scan, draft });
    }
    const image = src && failure !== "undecodable" && failure !== "tooLarge" && (
        <SourceImage
            src={src}
            corners={corners}
            kind={kind}
            read={(next) => read({ corners: next })}
            reverse={() => {
                if (scan) setDraft(reverseDraft(scan.draft));
            }}
            replace={replace}
        />
    );
    const sheet = (
        <EditorSheet label={t("bookPage.image.overlay")} full>
            {image}
        </EditorSheet>
    );
    return (
        <div className="flex h-full min-h-0 min-w-0 gap-5 text-sm text-wafuu-sumi">
            {split && <div className="min-w-0 max-w-[30rem] flex-1 overflow-auto">{image}</div>}
            <div
                className={cn(
                    "flex min-h-0 min-w-0 flex-1 flex-col",
                    kind === "wide" && "max-w-[16.375rem]",
                )}
            >
                {scan && !failure ? (
                    <Review
                        busy={busy}
                        scan={scan}
                        setDraft={setDraft}
                        src={src}
                        source={phone ? sheet : image}
                    />
                ) : (
                    <Panel
                        title={t("bookPage.give.image")}
                        onClose={() => actions.setPanel("moves")}
                    >
                        {kind === "middle" && image}
                        {failure && (
                            <div className="flex flex-col items-start gap-3 py-2">
                                <p role="alert" className="text-destructive">
                                    {t(`bookPage.image.${failure}`)}
                                </p>
                                {failure === "unavailable" ? (
                                    <button
                                        type="button"
                                        className={secondary}
                                        onClick={() => read({ corners })}
                                    >
                                        {t("bookPage.image.retry")}
                                    </button>
                                ) : (
                                    (!image || phone) && (
                                        <button
                                            type="button"
                                            className={secondary}
                                            onClick={replace}
                                        >
                                            {t("bookPage.image.replace")}
                                        </button>
                                    )
                                )}
                            </div>
                        )}
                    </Panel>
                )}
                {(!scan || failure) && <ReadingBoard busy={busy} />}
            </div>
        </div>
    );
}

export function ImagePanel() {
    const { image, actions } = useBookViewer();
    const [source, setSource] = useState<{ file: File; url: string }>();
    useEffect(() => {
        if (!image) return;
        const url = URL.createObjectURL(image);
        setSource({ file: image, url });
        return () => URL.revokeObjectURL(url);
    }, [image]);
    const input = useRef<HTMLInputElement>(null);
    if (!image || source?.file !== image) return null;
    return (
        <>
            <input
                ref={input}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const file = e.currentTarget.files?.[0];
                    if (file) actions.openImage(file);
                    e.currentTarget.value = "";
                }}
            />
            <ImageSession
                key={source.url}
                src={source.url}
                file={image}
                replace={() => input.current?.click()}
            />
        </>
    );
}
