import { parseStudySfen, type Square } from "@shogi/app-core";
import { type BoardCorners, createBoardReader } from "@shogi/board-reader";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookPositionText } from "@shogi/ui/components/book/BookSimilarCard";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import {
    type ReactElement,
    type ReactNode,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { createPortal } from "react-dom";
import { BOOK_GAP, type BookLayout, CARD_BORDER, CARD_PAD } from "../layout";
import { isOutdated } from "../outdated";
import { positionLabels } from "../similar/PositionCards";
import { openInBook, openRoute, routeTitle } from "../similar/route";
import { SimilarCards } from "../similar/SimilarCards";
import { useSimilar } from "../similar/useSimilar";
import { BookBoard } from "../viewer/BookBoard";
import { useBookViewer } from "../viewer/context";
import { Panel, PanelBody } from "../viewer/Panel";
import { PanelSheet } from "../viewer/PanelSheet";
import { OpenAsIs } from "./PositionControls";
import { ReviewRows } from "./ReviewRows";
import {
    assess,
    boardPart,
    type Draft,
    type ImageReview,
    inspect,
    positionOf,
    readDraft,
    reverseDraft,
    squares,
    unsettled,
} from "./reading";
import { guessCorners, type ImageSize, SourceImage } from "./SourceImage";
import { useEditorBoard } from "./useEditorBoard";
import { type Match, useMatches } from "./useMatches";

const EMPTY_SFEN = "9/9/9/9/9/9/9/9/9 b -";
/** 駒の読み違いが、これより多そうなら、囲みの合っていないことを疑ってもらう。 */
const MANY_DOUBTS = 16;
/** 盤の右に、升の行を置ける幅と、見つかった局面の言葉だけを置ける幅。 */
const ROWS_WIDTH = 290;
const TEXT_WIDTH = 200;
const COLUMN_GAP = 16;
/** 似た局面の札で、題が 1 行に入る幅。足りなければ、札の盤を小さくする。 */
const CARD_WIDTH = 336;
const NARROW_CARD_CELL = 16;
/** 読み取った盤の、升を押せる大きさの幅。 */
const MIN_BOARD_WIDTH = 340;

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
                        scan: { reading, draft: turned },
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

/** 読み取った盤の 1 マスと、盤の右に残る幅。右に何も置けなければ、幅は 0。 */
function boardPlan({ kind, movesWidth, lineWidth, panelHeight, headHeight }: BookLayout) {
    const outer = kind === "middle" ? movesWidth : movesWidth + BOOK_GAP + lineWidth;
    const width = outer - CARD_BORDER - 2 * CARD_PAD;
    const beside = [ROWS_WIDTH, TEXT_WIDTH].find((side) => width - side >= MIN_BOARD_WIDTH) ?? 0;
    const cell = Math.floor(
        Math.min(
            (width - 54 - (beside && beside + COLUMN_GAP)) / 10.6,
            (panelHeight - CARD_BORDER - headHeight - 28) / 9,
            36,
        ),
    );
    return { cell, beside: beside && width - 10.6 * cell - 54 - COLUMN_GAP };
}

interface ReadBoardProps {
    sfen: string;
    marked?: readonly number[];
    busy: boolean;
    onSquare?: (square: Square) => void;
}

const readingOverlay = (
    <div className="absolute inset-0 flex items-center justify-center">
        <div className="flex items-center gap-2 rounded-md bg-background px-3 py-2 text-sm text-wafuu-sumi">
            <ReadingStatus />
        </div>
    </div>
);
function ReadingStatus() {
    return (
        <>
            <Spinner size="sm" className="text-wafuu-sumi" label="" aria-hidden="true" />
            <span role="status">{t("bookPage.image.reading")}</span>
        </>
    );
}

/** 読み取った盤。スマホでは、いつもの盤の場所に出す。 */
function PhoneReadBoard({ busy, ...board }: ReadBoardProps) {
    useEditorBoard({ ...board, busy, overlay: busy ? readingOverlay : undefined });
    return null;
}

/** 読み取った盤。幅の広い画面では、いつもの盤の場所に渡された画像を置くので、欄の中に出す。 */
function InlineReadBoard({ sfen, marked = [], busy, onSquare }: ReadBoardProps) {
    const { layout, view } = useBookViewer();
    const position = parseStudySfen(sfen);
    return (
        <div className="shrink-0">
            <BookBoard
                cell={boardPlan(layout).cell}
                flipped={view.flipped}
                position={position}
                sfen={sfen}
                lastMove={null}
                arrows={null}
                marks={null}
                narrow={layout.kind === "phone"}
                override={{
                    position,
                    squares: marked.map((i) => squares[i]),
                    dimmed: busy,
                    overlay: busy ? readingOverlay : undefined,
                    onSquare: busy ? undefined : (square) => onSquare?.(square as Square),
                }}
                onMove={() => undefined}
            />
        </div>
    );
}

/** いつもの盤の場所に、渡された画像を置く。 */
function ImageSlot({ children }: { children: ReactNode }) {
    const { setBoardOverride } = useBookViewer();
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        setBoardOverride({ position: parseStudySfen(EMPTY_SFEN), slot: setSlot });
        return () => setBoardOverride(null);
    }, [setBoardOverride]);
    return (
        slot &&
        createPortal(
            <div className="size-full rounded-md bg-wafuu-washi-warm">{children}</div>,
            slot,
        )
    );
}

interface FoundProps {
    matches: readonly Match[] | null;
    failed: boolean;
    retry: () => void;
    opening: boolean;
    onOpening: () => void;
}

/** 読み取った盤が、定跡のどこにあるか。 */
function Found({ matches, failed, retry, opening, onOpening }: FoundProps) {
    const viewer = useBookViewer();
    const notation = useMoveDisplayNotation();
    if (failed) {
        return (
            <div className="flex flex-col items-start gap-2">
                <p role="alert" className="text-destructive">
                    {t("bookPage.place.failed")}
                </p>
                <Button variant="outline" onClick={retry}>
                    {t("bookPage.image.retry")}
                </Button>
            </div>
        );
    }
    if (!matches) return <Spinner size="sm" className="text-wafuu-sumi" />;
    if (matches.length === 0) {
        return (
            <div className="flex flex-col items-start gap-2">
                <p role="status">{t("bookPage.image.unknown")}</p>
                {!opening && (
                    <Button variant="outline" onClick={onOpening}>
                        {t("bookPage.image.openAsIs")}
                    </Button>
                )}
            </div>
        );
    }
    // 画像の向きのままの局面が 1 つだけなら、それを勧める。
    const [first, second] = matches;
    const likely = second && first.mirrored === second.mirrored ? null : first;
    return (
        <div className="flex flex-col gap-3">
            <p role="status">{t("bookPage.image.known")}</p>
            {matches.map((match) => (
                <div key={match.sfen} className="flex flex-col items-start gap-2">
                    <BookPositionText
                        position={match}
                        title={routeTitle(match, notation)}
                        showsHands
                        labels={positionLabels()}
                    />
                    <Button
                        variant={match === likely ? "default" : "outline"}
                        onClick={() => openRoute(viewer, match, "image")}
                    >
                        {match.mirrored && matches.length > 1
                            ? t("bookPage.image.openMirrored")
                            : t("bookPage.image.open")}
                    </Button>
                </div>
            ))}
        </div>
    );
}

interface ReviewProps {
    busy: boolean;
    scan: NonNullable<ImageReview["scan"]>;
    setDraft: (draft: Draft) => void;
    src: string;
    /** スマホで、渡された画像を開くボタン。 */
    source: ReactNode;
}

function Review({ busy, scan, setDraft, src, source }: ReviewProps) {
    const viewer = useBookViewer();
    const { book, state, layout, view } = viewer;
    const { draft, reading } = scan;
    const board = boardPart(draft);
    const { matches, failed, retry } = useMatches(busy ? null : board);
    const { beside } = boardPlan(layout);
    const none = matches?.length === 0;
    const search = useSimilar(book, none ? { board } : null);
    const [opening, setOpening] = useState(false);
    const doubtful = unsettled(draft);
    const problem = none && opening ? assess(draft, positionOf(draft)).problem : undefined;
    const rows = useRef<HTMLDivElement>(null);
    const readBoard = {
        sfen: `${board} b -`,
        marked: [...doubtful, ...(problem?.squares ?? [])],
        busy,
        onSquare(square: Square) {
            setDraft(inspect(draft, square));
            rows.current?.scrollIntoView?.({ block: "nearest" });
        },
    };
    const found = (
        <Found
            matches={matches}
            failed={failed}
            retry={retry}
            opening={opening}
            onOpening={() => setOpening(true)}
        />
    );
    const unsure = reading.needsCheck || draft.rows.length > MANY_DOUBTS;
    const rest = (
        <>
            {none && opening && (
                <OpenAsIs
                    draft={draft}
                    setDraft={setDraft}
                    reverse={() => setDraft(reverseDraft(draft))}
                />
            )}
            <div ref={rows} inert={busy} className="py-1">
                <p className="py-1 text-wafuu-sumi-light">
                    {unsure
                        ? t("bookPage.image.warning")
                        : doubtful.length > 0
                          ? t("bookPage.image.check", { n: doubtful.length })
                          : t("bookPage.image.hint")}
                </p>
                <ReviewRows draft={draft} setDraft={setDraft} corners={reading.corners} src={src} />
            </div>
            {none && (
                <section>
                    <h3 className="border-b border-border py-2 text-base font-medium">
                        {t("bookPage.similar.title")}
                    </h3>
                    <SimilarCards
                        search={search}
                        indexing={state.indexing}
                        flipped={view.flipped}
                        showsHands
                        cell={
                            beside >= ROWS_WIDTH && beside < CARD_WIDTH
                                ? NARROW_CARD_CELL
                                : undefined
                        }
                        onSelect={(index) => openInBook(viewer, search.found[index].sfen, "image")}
                    />
                </section>
            )}
        </>
    );
    if (layout.kind === "phone") {
        return (
            <PanelBody>
                <PhoneReadBoard {...readBoard} />
                <div className="flex gap-3 py-2">
                    {source}
                    <div className="min-w-0 flex-1">{found}</div>
                </div>
                {rest}
            </PanelBody>
        );
    }
    const allBeside = beside >= ROWS_WIDTH;
    return (
        <PanelBody>
            <div className="flex gap-4 py-2">
                {/* 右の列だけが長いので、送っても読み取った盤と見比べられるようにする。 */}
                <div className={cn("self-start", allBeside && "sticky top-2")}>
                    <InlineReadBoard {...readBoard} />
                </div>
                {beside > 0 && (
                    <div className="min-w-0 flex-1 pt-3">
                        {found}
                        {allBeside && rest}
                    </div>
                )}
            </div>
            {beside === 0 && found}
            {!allBeside && rest}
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
    const { scan, setDraft, read, fit, busy, failure, corners: known } = useReading(review);
    const [size, setSize] = useState<ImageSize>({ width: 0, height: 0 });
    const [sheet, setSheet] = useState(false);
    const phone = layout.kind === "phone";
    const missed = failure === "noBoard";
    const corners = known ?? (missed && size.width > 0 ? guessCorners(size) : null);
    const source = failure !== "undecodable" && failure !== "tooLarge" && (
        <SourceImage
            src={src}
            size={size}
            onLoad={setSize}
            corners={corners}
            // 囲みの見つからなかった画像は、四隅がそろってから読む。
            onChange={missed ? fit : read}
        />
    );
    const readFitted = missed && (
        <Button
            disabled={!corners}
            onClick={() => {
                if (corners) read(corners);
                setSheet(false);
            }}
        >
            {t("bookPage.image.readFitted")}
        </Button>
    );
    const change = (
        <Button variant="outline" onClick={replace}>
            {t("bookPage.image.replace")}
        </Button>
    );
    const sourceSheet = (trigger: ReactElement) => (
        <PanelSheet
            title={t("bookPage.image.source")}
            trigger={trigger}
            open={sheet}
            onOpenChange={setSheet}
        >
            <div className="flex h-full flex-col gap-2">
                {missed && <p>{t("bookPage.image.fitHint")}</p>}
                <div className="min-h-0 flex-1">{source}</div>
                {readFitted}
            </div>
        </PanelSheet>
    );

    function failed(reason: NonNullable<typeof failure>) {
        const outdated = reason === "outdated";
        return (
            <div className="flex flex-col items-start gap-3 py-2">
                <p role="alert" className="font-medium">
                    {outdated ? t("bookPage.viewer.outdated") : t(`bookPage.image.${reason}`)}
                </p>
                {missed && !phone && <p>{t("bookPage.image.fitHint")}</p>}
                <div className="flex flex-wrap gap-2">
                    {missed &&
                        (phone
                            ? sourceSheet(<Button>{t("bookPage.image.fitCorners")}</Button>)
                            : readFitted)}
                    {outdated && (
                        <Button onClick={() => location.reload()}>
                            {t("bookPage.viewer.reload")}
                        </Button>
                    )}
                    {reason === "unavailable" && (
                        <Button onClick={() => read()}>{t("bookPage.image.retry")}</Button>
                    )}
                    {!outdated && change}
                </div>
            </div>
        );
    }
    const ReadBoard = phone ? PhoneReadBoard : InlineReadBoard;
    return (
        <Panel
            title={t("bookPage.give.image")}
            // 読めなかったときは、理由のすぐ下に出す。
            actions={!failure && change}
            onClose={() => actions.setPanel("moves")}
            scroll={false}
            fills={!failure}
            className="text-wafuu-sumi"
        >
            {phone ? (
                failure &&
                source && (
                    <ImageSlot>
                        <img src={src} alt="" className="size-full object-contain" />
                    </ImageSlot>
                )
            ) : (
                <ImageSlot>{source}</ImageSlot>
            )}
            {scan && !failure ? (
                <Review
                    busy={busy}
                    scan={scan}
                    setDraft={setDraft}
                    src={src}
                    source={
                        phone &&
                        sourceSheet(
                            <button
                                type="button"
                                className="flex shrink-0 cursor-pointer flex-col items-center gap-1 rounded-md text-xs text-wafuu-sumi-light focus-visible:focus-ring"
                            >
                                <img src={src} alt="" className="size-20 object-contain" />
                                {t("bookPage.image.source")}
                            </button>,
                        )
                    }
                />
            ) : (
                <PanelBody>
                    {failure ? failed(failure) : <ReadBoard sfen={EMPTY_SFEN} busy={busy} />}
                </PanelBody>
            )}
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
