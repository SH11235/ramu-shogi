import { type BoardCorners, createBoardReader } from "@shogi/board-reader";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isOutdated } from "../outdated";
import { useBookViewer } from "../viewer/context";
import { Panel, PanelBody } from "../viewer/Panel";
import {
    Alternatives,
    EditorSheet,
    focusHand,
    Hands,
    type HandType,
    MissingPieces,
    PositionFooter,
    secondary,
    Turn,
} from "./PositionControls";
import { ReviewRows } from "./ReviewRows";
import {
    type Draft,
    type ImageReview,
    inspect,
    readDraft,
    reverseDraft,
    type Settings,
} from "./reading";
import { SimilarBoards } from "./SimilarBoards";
import { SourceImage } from "./SourceImage";
import { useEditorBoard } from "./useEditorBoard";
import { usePosition } from "./usePosition";

/** 画像を読む。読んだ結果と直した分は、欄の外に置いて残す。 */
function useReading({ file, corners, scan, failure, unread }: ImageReview) {
    const { setImage } = useBookViewer();
    const reader = useRef<ReturnType<typeof createBoardReader> | null>(null);
    /** 別の画像に替わった後に届いた結果は入れない。 */
    const update = (change: (now: ImageReview) => Partial<ImageReview>) =>
        setImage((now) => (now?.file === file ? { ...now, ...change(now) } : now));
    const settle = useEffectEvent(update);
    useEffect(() => {
        const local = createBoardReader();
        reader.current = local;
        return () => local.dispose();
    }, []);
    useEffect(() => {
        if (!unread) return;
        const controller = new AbortController();
        const { signal } = controller;
        reader.current?.read(file, { corners, signal }).then(
            async (result) => {
                const outdated =
                    !result.ok && result.reason === "unavailable" && (await isOutdated());
                if (signal.aborted) return;
                if (!result.ok) {
                    const reason = outdated ? "outdated" : result.reason;
                    return settle(() => ({ unread: false, failure: reason }));
                }
                const { reading } = result;
                settle(({ scan: before }) => {
                    const draft = readDraft(reading.squares);
                    draft.manual = before?.draft.manual ?? {};
                    const turned = before?.draft.reversed ? reverseDraft(draft) : draft;
                    return {
                        unread: false,
                        scan: { reading, total: draft.queue.length, draft: turned },
                    };
                });
            },
            // 断られるのは、中止したときだけ。
            () => {},
        );
        return () => controller.abort();
    }, [file, corners, unread]);
    return {
        scan,
        failure,
        busy: unread,
        corners: corners ?? scan?.reading.corners,
        read: (next = corners) =>
            update(() => ({ corners: next, unread: true, failure: undefined })),
        fit: (next: BoardCorners) => update(() => ({ corners: next })),
        setDraft: (draft: Draft) =>
            update((now) => (now.scan ? { scan: { ...now.scan, draft } } : {})),
    };
}

function ReadingBoard({ busy }: { busy: boolean }) {
    const { current } = useBookViewer();
    useEditorBoard({ sfen: current.sfen, busy, overlay: busy ? readingOverlay : null });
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
    scan: NonNullable<ImageReview["scan"]>;
    setDraft: (d: Draft) => void;
    src: string;
    source: React.ReactNode;
}) {
    const { layout, book } = useBookViewer();
    const { draft, reading, total } = scan;
    const result = usePosition(book, draft);
    const scroll = useRef<HTMLDivElement>(null);
    const rows = useRef<HTMLDivElement>(null);
    useEditorBoard({
        sfen: result.key,
        queue: draft.queue,
        trouble: result.problem?.squares,
        onSquare: (square) => {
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
        overlay: busy ? readingOverlay : null,
    });
    const controls = {
        result,
        change: (changes: Partial<Settings>) =>
            setDraft({ ...draft, manual: { ...draft.manual, ...changes } }),
    };
    const phone = layout.kind === "phone";
    /** スマホの持ち駒のシート。`focus` は、開いて移る先の駒。 */
    const [sheet, setSheet] = useState<{ open: boolean; focus?: HandType }>({ open: false });
    return (
        <PanelBody
            ref={scroll}
            footer={
                <PositionFooter
                    result={result}
                    from="image"
                    busy={busy}
                    onMissing={phone ? (focus) => setSheet({ open: true, focus }) : undefined}
                />
            }
        >
            {layout.kind === "middle" && source}
            <div ref={rows}>
                <div className="flex items-center gap-2 py-1">
                    {phone && source}
                    <Turn {...controls} />
                </div>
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
            </div>
            <Alternatives {...controls} />
            {phone ? (
                <div className="grid py-1">
                    <EditorSheet
                        label={t("bookPage.image.hands")}
                        open={sheet.open}
                        onOpenChange={(open) => setSheet({ open })}
                        onOpenAutoFocus={(event) => {
                            if (!sheet.focus) return;
                            event.preventDefault();
                            focusHand(sheet.focus);
                        }}
                    >
                        <Hands {...controls} />
                        <MissingPieces result={result} />
                    </EditorSheet>
                </div>
            ) : (
                <Hands {...controls} />
            )}
            {!busy && !result.line && <SimilarBoards board={result.board} />}
        </PanelBody>
    );
}

interface ImageSessionProps {
    review: ImageReview;
    src: string;
    replace: () => void;
}

function ImageSession({ review, src, replace }: ImageSessionProps) {
    const { layout, actions } = useBookViewer();
    const { scan, setDraft, read, fit, busy, failure, corners } = useReading(review);
    const [overlaid, setOverlaid] = useState(false);
    const { kind } = layout;
    const split = kind === "wide" || kind === "tall";
    const phone = kind === "phone";
    const missed = failure === "noBoard";
    const outdated = failure === "outdated";
    const image = src && failure !== "undecodable" && failure !== "tooLarge" && (
        <SourceImage
            src={src}
            corners={corners}
            missed={missed}
            kind={kind}
            read={read}
            fit={fit}
            reverse={() => {
                if (scan) setDraft(reverseDraft(scan.draft));
                // スマホでは、重ねた画像が、向きの替わった盤を隠している。
                setOverlaid(false);
            }}
            replace={replace}
        />
    );
    const sheet = (
        <EditorSheet
            label={t(missed ? "bookPage.image.fitCorners" : "bookPage.image.overlay")}
            full
            {...(missed ? { defaultOpen: true } : { open: overlaid, onOpenChange: setOverlaid })}
        >
            {missed && (
                <p role="alert" className="text-sm text-destructive">
                    {t("bookPage.image.noBoard")}
                </p>
            )}
            {image}
        </EditorSheet>
    );
    return (
        <Panel
            title={t("bookPage.give.image")}
            onClose={() => actions.setPanel("moves")}
            scroll={false}
            className="text-wafuu-sumi"
        >
            <div className="flex min-h-0 min-w-0 flex-1 gap-5">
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
                        <PanelBody>
                            {kind === "middle" && image}
                            {failure && (
                                <div className="flex flex-col items-start gap-3 py-2">
                                    <p role="alert" className="text-destructive">
                                        {outdated
                                            ? t("bookPage.viewer.outdated")
                                            : t(`bookPage.image.${failure}`)}
                                    </p>
                                    {outdated || failure === "unavailable" ? (
                                        <button
                                            type="button"
                                            className={secondary}
                                            onClick={() => (outdated ? location.reload() : read())}
                                        >
                                            {t(
                                                outdated
                                                    ? "bookPage.viewer.reload"
                                                    : "bookPage.image.retry",
                                            )}
                                        </button>
                                    ) : (
                                        (!image || phone) && (
                                            <div className="flex gap-2">
                                                {image && sheet}
                                                <button
                                                    type="button"
                                                    className={cn(secondary, "min-h-11")}
                                                    onClick={replace}
                                                >
                                                    {t("bookPage.image.replace")}
                                                </button>
                                            </div>
                                        )
                                    )}
                                </div>
                            )}
                        </PanelBody>
                    )}
                    {(!scan || failure) && <ReadingBoard busy={busy} />}
                </div>
            </div>
        </Panel>
    );
}

export function ImagePanel() {
    const { image, actions } = useBookViewer();
    const file = image?.file;
    const [source, setSource] = useState<{ file: File; url: string }>();
    useEffect(() => {
        if (!file) return;
        const url = URL.createObjectURL(file);
        setSource({ file, url });
        return () => URL.revokeObjectURL(url);
    }, [file]);
    const input = useRef<HTMLInputElement>(null);
    if (!source || source.file !== image?.file) return null;
    return (
        <>
            <input
                ref={input}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    const picked = e.currentTarget.files?.[0];
                    if (picked) actions.openImage(picked);
                    e.currentTarget.value = "";
                }}
            />
            <ImageSession
                key={source.url}
                src={source.url}
                review={image}
                replace={() => input.current?.click()}
            />
        </>
    );
}
