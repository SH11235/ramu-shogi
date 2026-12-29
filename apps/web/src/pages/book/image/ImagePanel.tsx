import { type Player, parseStudySfen, type Square } from "@shogi/app-core";
import {
    type BoardCorners,
    type BoardReading,
    canReview,
    createBoardReader,
} from "@shogi/board-reader";
import type { SimilarPosition } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookChoice } from "@shogi/ui/components/book/BookChoice";
import { BookPositionText } from "@shogi/ui/components/book/BookSimilarCard";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import {
    type ReactNode,
    type RefObject,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { createPortal } from "react-dom";
import { BOOK_GAP, type BookLayout, CARD_BORDER, CARD_PAD } from "../layout";
import { UnreadableBook } from "../moves/UnreadableBook";
import { useSlow } from "../moves/useShownPosition";
import { isOutdated } from "../outdated";
import { positionLabels } from "../similar/PositionCards";
import { openInBook, openRoute, routeTitle } from "../similar/route";
import { SimilarCards } from "../similar/SimilarCards";
import { useSimilar } from "../similar/useSimilar";
import { TEXT_LINK_CLASS } from "../textLink";
import { BookBoard } from "../viewer/BookBoard";
import { useBookViewer } from "../viewer/context";
import { Panel, PanelBody } from "../viewer/Panel";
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
    sides,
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
/** 似た局面の札で、題が 1 行に入る幅。足りないときと、2 枚を並べるスマホでは、札の盤を小さくする。 */
const CARD_WIDTH = 336;
const NARROW_CARD_CELL = 16;
/** 読み取った盤の、升を押せる大きさの幅。 */
const MIN_BOARD_WIDTH = 340;

/** 囲みの合っていないことを疑ってもらうか。 */
const isUnsure = ({ reading, draft }: NonNullable<ImageReview["scan"]>) =>
    reading.needsCheck || draft.rows.length > MANY_DOUBTS;

type Reader = RefObject<ReturnType<typeof createBoardReader> | null>;

/** 読んだ盤。前に読んでいれば、入れた手番と持ち駒、盤の向きを引き継ぐ。 */
function scanned(reading: BoardReading, before: ImageReview["scan"]) {
    const read = readDraft(reading.squares);
    if (!before) return { reading, draft: read };
    const { reversed, manual } = before.draft;
    return { reading, draft: { ...(reversed ? reverseDraft(read) : read), manual } };
}

/** 読んだか直した盤にする。盤が替われば、やめてあった探しも、また始める。 */
const withScan = (
    { scan: before, stopped }: ImageReview,
    scan: NonNullable<ImageReview["scan"]>,
) => ({
    scan,
    stopped: stopped && before && boardPart(before.draft) === boardPart(scan.draft),
});

/** 画像を読む。読んだ結果と直した分は、欄の外に置いて残す。 */
function useReading({ file, corners, scan, failure, unread }: ImageReview, reader: Reader) {
    const { setImage } = useBookViewer();
    /** サーバーの読み直しを待っている。途中で欄を閉じたら、読めていた盤のままにして、頼み直さない。 */
    const [rechecking, setRechecking] = useState(false);
    /** 別の画像に替わった後に届いた結果は入れない。 */
    const update = (change: (now: ImageReview) => Partial<ImageReview>) =>
        setImage((now) => (now?.file === file ? { ...now, ...change(now) } : now));
    const settle = useEffectEvent(update);
    useEffect(() => {
        if (!unread) return;
        const controller = new AbortController();
        const { signal } = controller;
        reader.current?.read(file, { corners, signal }).then(
            async (result) => {
                const outdated =
                    !result.ok && result.reason === "unavailable" && (await isOutdated());
                if (signal.aborted) return;
                settle((now) => ({
                    unread: false,
                    ...(result.ok
                        ? withScan(now, scanned(result.reading, now.scan))
                        : { failure: outdated ? "outdated" : result.reason }),
                }));
            },
            // 断られるのは、中止したときだけ。
            () => {},
        );
        return () => controller.abort();
    }, [file, corners, unread, reader]);
    return {
        scan,
        failure,
        busy: unread || rechecking,
        corners: corners ?? scan?.reading.corners,
        read: (next = corners) =>
            update(() => ({ corners: next, unread: true, failure: undefined })),
        recheck: () => {
            setRechecking(true);
            reader.current
                ?.read(file, { corners, remote: true })
                .then(
                    (result) =>
                        update((now) => {
                            const { scan } = now;
                            if (result.ok && result.reading.review === "completed") {
                                return withScan(now, scanned(result.reading, scan));
                            }
                            // 送れる升が無いか、届かなければ、端末で読めていた盤を残す。
                            return scan
                                ? {
                                      scan: {
                                          ...scan,
                                          reading: { ...scan.reading, review: "failed" },
                                      },
                                  }
                                : {};
                        }),
                    // 断られるのは、中止したときだけ。
                    () => {},
                )
                .finally(() => setRechecking(false));
        },
        fit: (next: BoardCorners) => update(() => ({ corners: next })),
        setDraft: (draft: Draft) =>
            update((now) =>
                now.scan
                    ? withScan(now, {
                          reading: { ...now.scan.reading, review: undefined },
                          draft,
                      })
                    : {},
            ),
        keep: (change: Partial<ImageReview>) => update(() => change),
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
    /** 後手を手前にして出す。 */
    flipped?: boolean;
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
function InlineReadBoard({ sfen, flipped = false, marked = [], busy, onSquare }: ReadBoardProps) {
    const { layout } = useBookViewer();
    const position = parseStudySfen(sfen);
    return (
        <div className="shrink-0">
            <BookBoard
                cell={boardPlan(layout).cell}
                flipped={flipped}
                position={position}
                sfen={sfen}
                lastMove={null}
                moves={null}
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

interface ImageSlotProps {
    /** 渡された画像。無ければ、場所だけを薄い面で示す。 */
    children: ReactNode;
    /** 画像の上に重ねる物。 */
    overlay?: ReactNode;
}

/** いつもの盤の場所に、渡された画像を置く。 */
function ImageSlot({ children, overlay }: ImageSlotProps) {
    const { setBoardOverride } = useBookViewer();
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        setBoardOverride({ position: parseStudySfen(EMPTY_SFEN), slot: setSlot });
        return () => setBoardOverride(null);
    }, [setBoardOverride]);
    return (
        slot &&
        createPortal(
            <div
                className={cn("relative size-full rounded-md", !children && "bg-wafuu-washi-warm")}
            >
                {children}
                {overlay}
            </div>,
            slot,
        )
    );
}

interface FoundProps {
    matches: readonly Match[] | null;
    /** `matches` は直す前の盤のもの。 */
    checking: boolean;
    /** どちらの向きでも定跡にある盤の、手前の側。片方の向きにしか無ければ省く。 */
    near?: { side: Player; onChange: (side: Player) => void };
    /** 見直す升が残っていない。 */
    settled: boolean;
    onOpen: (match: Match) => void;
    failed: boolean;
    /** 定跡を読めなくなっている。探し直しても直らない。 */
    unreadable: boolean;
    retry: () => void;
    /** 手番と持ち駒の欄を、下に出している。 */
    filling: boolean;
    onFill: () => void;
}

/** 読み取った盤が、定跡のどこにあるか。 */
function Found({
    matches,
    checking,
    near,
    settled,
    onOpen,
    failed,
    unreadable,
    retry,
    filling,
    onFill,
}: FoundProps) {
    const notation = useMoveDisplayNotation();
    if (failed && !unreadable) {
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
    if (failed || matches?.length === 0) {
        return (
            <div className="flex flex-col items-start gap-2">
                {!failed && <p role="status">{t("bookPage.image.unknown")}</p>}
                {!filling && (
                    <Button variant="outline" onClick={onFill}>
                        {t("bookPage.image.openAsIs")}
                    </Button>
                )}
                {unreadable && <UnreadableBook />}
            </div>
        );
    }
    if (!matches && !near) return <Spinner size="sm" className="text-wafuu-sumi" />;
    return (
        <div className="flex flex-col gap-3">
            <p role="status">{t("bookPage.image.known")}</p>
            {near && (
                <BookChoice
                    className="md:max-w-80"
                    value={near.side}
                    onChange={near.onChange}
                    options={sides.map((side) => ({
                        value: side,
                        label: t(
                            side === "sente"
                                ? "bookPage.image.nearSente"
                                : "bookPage.image.nearGote",
                        ),
                    }))}
                />
            )}
            {matches && (
                <div inert={checking} className="flex flex-col gap-3">
                    {matches.map((match) => (
                        <div key={match.sfen} className="flex flex-col items-start gap-2">
                            <BookPositionText
                                position={match}
                                title={routeTitle({ ...match, mirrored: false }, notation)}
                                showsHands
                                labels={positionLabels()}
                            />
                            <Button
                                // 盤が同じで手番や持ち駒の違う局面が並ぶ間と、駒を見直す間は、どれも勧めない。
                                variant={settled && matches.length === 1 ? "default" : "outline"}
                                onClick={() => onOpen(match)}
                            >
                                {t("bookPage.image.open")}
                            </Button>
                        </div>
                    ))}
                </div>
            )}
            {unreadable && <UnreadableBook />}
        </div>
    );
}

interface ReviewProps {
    busy: boolean;
    review: ImageReview;
    scan: NonNullable<ImageReview["scan"]>;
    setDraft: (draft: Draft) => void;
    /** 欄を閉じても残すものを替える。 */
    keep: (change: Partial<ImageReview>) => void;
    src: string;
    /** 読み取った盤の代わりに、渡された画像を出している。 */
    covered: boolean;
}

/** 利用者が欄を送ったか、何かを押したと分かる出来事。 */
const INPUTS = ["wheel", "pointerdown", "keydown", "click"] as const;

function Review({ busy, review: kept, scan, setDraft: save, keep, src, covered }: ReviewProps) {
    const viewer = useBookViewer();
    const { book, state, layout } = viewer;
    const { reading } = scan;
    const {
        matches: known,
        outdated,
        checking,
        failed: missed,
        retry,
    } = useMatches(boardPart(scan.draft), reading.squares);
    // 駒を直すたびに外すと下の行が動くので、次が届くまで前の結果を残す。長引いたら、探していることを出す。
    const late = useSlow(checking);
    // 画像を読み直す間は、前に読んだ盤の結果を出さない。同じ盤に読めたら使えるように、探すのはやめない。
    const all = busy || outdated || late ? null : known;
    const failed = !busy && missed;
    const hasBoth = new Set(known?.map(({ mirrored }) => mirrored)).size > 1;
    const matches = hasBoth ? (all?.filter(({ mirrored }) => !mirrored) ?? null) : all;
    // 定跡にあるのが先後を入れ替えた局面だけなら、後手が手前の画像。直している間に見つからなくなっても、
    // 盤の向きは替えない。
    const turned = known?.length ? known.every(({ mirrored }) => mirrored) : kept.turned === true;
    const orient = turned ? reverseDraft : (draft: Draft) => draft;
    const draft = orient(scan.draft);
    const setDraft = (next: Draft) => save(orient(next));
    // どちらの向きに読んでも、画像と同じ絵で見せる。
    const flipped = draft.reversed;
    const board = boardPart(draft);
    const { beside } = boardPlan(layout);
    const phone = layout.kind === "phone";
    const allBeside = !phone && beside >= ROWS_WIDTH;
    const none = !checking && matches?.length === 0;
    const unreadable = Boolean(state.failure || (failed && viewer.failure));
    const search = useSimilar(
        book,
        state.additions,
        { board },
        {
            ready: !checking && known?.length === 0,
            stopped: kept.stopped === true,
            setStopped: (stopped) => keep({ stopped }),
        },
    );
    // 盤を直すたびに札を外すと、欄が縮んで、送った位置が先頭へ戻る。次の札がそろうまで、前の盤の札を残す。
    const [cards, setCards] = useState<{ found: SimilarPosition[]; flipped: boolean } | null>(null);
    const isEnough = search.slow && search.found.length >= (cards?.found.length ?? 0);
    const settled = none && (search.status !== "searching" || isEnough);
    const isLatest = cards?.found === search.found && cards.flipped === flipped;
    if (failed || matches?.length) {
        if (cards) setCards(null);
    } else if (none && (settled ? !isLatest : !cards)) {
        setCards({ found: search.found, flipped });
    }
    // 手番と持ち駒の欄は、定跡に見つかるまで出しておく。
    const isFound = Boolean(matches?.length);
    const filling = kept.filling === true && !isFound;
    const settle = useEffectEvent(keep);
    useEffect(() => {
        settle({ turned, ...(isFound && { filling: false }) });
    }, [turned, isFound]);
    const form = useRef<HTMLFieldSetElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    /** 前の所まで送り直している。利用者が何かしたら終える。 */
    const restoring = useRef(true);
    /** 送り直して着いた位置。 */
    const reached = useRef(0);
    /** 着いた位置から利用者が送った。その後で同じ位置へ戻しても、送ったことに替わりはない。 */
    const moved = useRef(false);
    const restore = useEffectEvent((element: HTMLElement) => {
        element.scrollTop = kept.scroll ?? 0;
        reached.current = element.scrollTop;
    });
    // 開き直した定跡では、見つかった局面が後から届く。それまでは欄が低く、届くと上の物が伸びて、いまの位置もずれる。
    useLayoutEffect(() => {
        if (restoring.current && panel.current) restore(panel.current);
    });
    useLayoutEffect(() => {
        const element = panel.current;
        if (!element) return;
        const stop = () => {
            restoring.current = false;
        };
        // 読み上げソフトなどは、入力の合図なしに送る。欄が縮んで下の端に詰まっただけなら、続ける。
        const stopIfMoved = () => {
            const { scrollTop, clientHeight, scrollHeight } = element;
            const isAtBottom = scrollTop + clientHeight >= scrollHeight - 1;
            const isClamped = scrollTop < reached.current && isAtBottom;
            if (scrollTop === reached.current || isClamped) return;
            stop();
            moved.current = true;
        };
        element.addEventListener("scroll", stopIfMoved);
        for (const type of INPUTS) document.addEventListener(type, stop, true);
        return () => {
            element.removeEventListener("scroll", stopIfMoved);
            for (const type of INPUTS) document.removeEventListener(type, stop, true);
            // 欄が低くて前の所に着けなくても、送らずに離れたなら、前の所を覚えておく。
            const { scrollTop } = element;
            if (moved.current || scrollTop !== reached.current) settle({ scroll: scrollTop });
        };
    }, []);
    /** 札を押してから局面が開くまでに替わったかを見分ける、いまの盤。 */
    const latestBoard = useRef<string | null>(null);
    useLayoutEffect(() => {
        latestBoard.current = busy ? null : board;
        return () => {
            latestBoard.current = null;
        };
    }, [busy, board]);
    const doubtful = unsettled(draft);
    const problem = filling ? assess(draft, positionOf(draft)).problem : undefined;
    const rows = useRef<HTMLDivElement>(null);
    const readBoard = {
        // 画像から読まない持ち駒も、勧める局面の分を出す。
        sfen: !checking && matches?.length === 1 ? matches[0].sfen : `${board} b -`,
        flipped,
        marked: [...doubtful, ...(problem?.squares ?? [])],
        busy,
        onSquare(square: Square) {
            setDraft(inspect(draft, square));
            // 押した升の行が描かれてから送る。
            requestAnimationFrame(() => rows.current?.scrollIntoView?.({ block: "nearest" }));
        },
    };
    const covering = reading.obstructed && (
        <p role="alert" className="pb-2 text-destructive">
            {t("bookPage.image.obstructed")}
        </p>
    );
    const found = (
        <Found
            matches={matches}
            checking={checking}
            near={
                hasBoth
                    ? {
                          side: draft.reversed ? "gote" : "sente",
                          onChange: (side) => {
                              if ((side === "gote") !== draft.reversed) save(reverseDraft(draft));
                          },
                      }
                    : undefined
            }
            settled={!reading.obstructed && doubtful.length === 0}
            onOpen={(match) =>
                openRoute(
                    { ...viewer, view: { ...viewer.view, flipped: scan.draft.reversed } },
                    match,
                    "image",
                )
            }
            failed={failed}
            unreadable={unreadable}
            retry={retry}
            filling={filling}
            onFill={() => {
                keep({ filling: true });
                // 押したボタンは、この欄と入れ替わりに消える。
                requestAnimationFrame(() => {
                    form.current?.focus({ preventScroll: true });
                    form.current?.scrollIntoView?.({ block: "nearest" });
                });
            }}
        />
    );
    const hint = (
        <p className="py-1 text-wafuu-sumi-light">
            {!reading.obstructed && isUnsure(scan)
                ? t("bookPage.image.warning")
                : doubtful.length > 0
                  ? t("bookPage.image.check", { n: doubtful.length })
                  : t("bookPage.image.hint")}
        </p>
    );
    // 案内は、盤の右に置ければ、升を押して見直す升が増えても、そこから動かさない。
    const hintsBeside = !phone && beside > 0 && !allBeside;
    const review = (
        <div ref={rows} inert={busy} className="py-1">
            {!hintsBeside && hint}
            <ReviewRows draft={draft} setDraft={setDraft} corners={reading.corners} src={src} />
        </div>
    );
    // 駒を見直すと見つかる局面が替わるので、読み取りに自信の無い升があれば先に出す。利用者が升を押して加えた分は、
    // 欄の低いスマホでだけ、盤のすぐ下に出す。
    const reviewsFirst = phone
        ? draft.rows.length > 0
        : reading.squares.some(({ doubtful }) => doubtful);
    const rest = (
        <>
            {filling && (
                <OpenAsIs
                    ref={form}
                    draft={draft}
                    setDraft={setDraft}
                    reverse={() => setDraft(reverseDraft(draft))}
                    busy={busy}
                    checking={!busy && checking && !unreadable}
                    onOpen={(line) =>
                        viewer.actions.open(line, "image", {
                            ply: line.startPly,
                            flipped: draft.reversed,
                        })
                    }
                />
            )}
            {!(reviewsFirst && (phone || allBeside)) && review}
            {cards && !unreadable && (
                <section>
                    <h3 className="border-b border-border py-2 text-base font-medium">
                        {t("bookPage.similar.title")}
                    </h3>
                    <SimilarCards
                        search={{ ...search, found: cards.found }}
                        stale={!settled}
                        waiting={!none}
                        indexing={state.indexing}
                        flipped={cards.flipped}
                        showsHands
                        titled={false}
                        stacked={!allBeside}
                        unreadable={viewer.failure !== null}
                        cell={
                            phone || (allBeside && beside < CARD_WIDTH)
                                ? NARROW_CARD_CELL
                                : undefined
                        }
                        onSelect={(index) =>
                            openInBook(
                                { ...viewer, view: { ...viewer.view, flipped } },
                                cards.found[index].sfen,
                                "image",
                                () => latestBoard.current === board,
                            )
                        }
                    />
                </section>
            )}
        </>
    );
    if (phone) {
        return (
            <PanelBody ref={panel}>
                {!covered && <PhoneReadBoard {...readBoard} />}
                {covering && <div className="pt-2">{covering}</div>}
                {reviewsFirst && review}
                <div className="py-2">{found}</div>
                {rest}
                <Credits />
            </PanelBody>
        );
    }
    return (
        <PanelBody ref={panel}>
            <div className="flex gap-4 py-2">
                {/* 右の列だけが長いので、送っても読み取った盤と見比べられるようにする。 */}
                <div className={cn("self-start", allBeside && "sticky top-2")}>
                    <InlineReadBoard {...readBoard} />
                </div>
                {beside > 0 && (
                    <div className="min-w-0 flex-1 pt-3">
                        {covering}
                        {allBeside && reviewsFirst && review}
                        {found}
                        {hintsBeside && hint}
                        {allBeside && rest}
                    </div>
                )}
            </div>
            {beside === 0 && covering}
            {beside === 0 && found}
            {!allBeside && rest}
            <Credits />
        </PanelBody>
    );
}

/** 読み取りの学習に使った素材の作者と条件。条件が表示を求めるので、読み取りを使う所から開けるようにする。 */
function Credits() {
    return (
        <a
            className={cn("inline-flex min-h-11 items-center text-xs", TEXT_LINK_CLASS)}
            href={`${import.meta.env.BASE_URL}board-reader-LICENSE.txt`}
            target="_blank"
            rel="noreferrer"
        >
            {t("bookPage.image.credits")}
        </a>
    );
}

interface ImageSessionProps {
    review: ImageReview;
    src: string;
    reader: Reader;
    replace: () => void;
}

function ImageSession({ review, src, reader, replace }: ImageSessionProps) {
    const { layout, actions } = useBookViewer();
    const {
        scan,
        setDraft,
        keep,
        read,
        recheck,
        fit,
        busy,
        failure,
        corners: known,
    } = useReading(review, reader);
    const [size, setSize] = useState<ImageSize>({ width: 0, height: 0 });
    /** スマホの盤の場所に、読み取った盤と渡された画像のどちらを出すか。 */
    const [seen, setSeen] = useState<"read" | "source">("read");
    const phone = layout.kind === "phone";
    const missed = failure === "noBoard";
    const readable = scan !== undefined && !failure;
    const corners = known ?? (missed && size.width > 0 ? guessCorners(size) : null);
    const source = failure !== "undecodable" && failure !== "tooLarge" && (
        <SourceImage
            src={src}
            size={size}
            onLoad={setSize}
            corners={corners}
            // 囲みを直してもらう間は、画像の全体を見せる。
            zoomed={readable && !isUnsure(scan)}
            // 囲みの見つからなかった画像は、四隅がそろってから読む。
            onChange={missed ? fit : read}
        />
    );
    const readFitted = missed && (
        <Button disabled={!corners} onClick={() => corners && read(corners)}>
            {t("bookPage.image.readFitted")}
        </Button>
    );
    const change = (
        // 題の長い言語で幅が足りなければ、2 段に書く。
        <Button
            variant="outline"
            className="shrink leading-tight whitespace-normal"
            onClick={replace}
        >
            {t("bookPage.image.replace")}
        </Button>
    );
    function failed(reason: NonNullable<typeof failure>) {
        const outdated = reason === "outdated";
        return (
            <div className="flex flex-col items-start gap-3 py-2">
                <p role="alert" className="font-medium">
                    {outdated ? t("bookPage.viewer.outdated") : t(`bookPage.image.${reason}`)}
                </p>
                {missed && <p>{t("bookPage.image.fitHint")}</p>}
                {readFitted}
                {outdated && (
                    <Button onClick={() => location.reload()}>{t("bookPage.viewer.reload")}</Button>
                )}
                {reason === "unavailable" && (
                    <Button onClick={() => read()}>{t("bookPage.image.retry")}</Button>
                )}
            </div>
        );
    }
    const ReadBoard = phone ? PhoneReadBoard : InlineReadBoard;
    const covered = phone && seen === "source";
    return (
        <Panel
            title={t("bookPage.give.image")}
            actions={failure !== "outdated" && change}
            onClose={actions.closePanel}
            scroll={false}
            className="text-wafuu-sumi"
        >
            {(!phone || (source && (failure || (readable && covered)))) && (
                <ImageSlot
                    overlay={
                        // 続けて四隅を動かせるように、押しても下の画像に届かせる。
                        covered &&
                        busy && <div className="pointer-events-none">{readingOverlay}</div>
                    }
                >
                    {source}
                </ImageSlot>
            )}
            {readable && phone && (
                <BookChoice
                    className="mx-2 mt-2 h-11 shrink-0"
                    value={seen}
                    onChange={setSeen}
                    options={[
                        { value: "read", label: t("bookPage.image.readBoard") },
                        { value: "source", label: t("bookPage.image.source") },
                    ]}
                />
            )}
            {canReview() && readable && !covered && scan.reading.review && (
                <div className="mx-2 mt-1 shrink-0 text-center text-xs" role="status">
                    {scan.reading.review === "available" ? (
                        <Button
                            className="h-auto min-h-9 whitespace-normal text-xs"
                            disabled={busy}
                            onClick={recheck}
                        >
                            {t("bookPage.image.sendCells")}
                        </Button>
                    ) : scan.reading.review === "completed" ? (
                        t("bookPage.image.remoteDone")
                    ) : (
                        t("bookPage.image.remoteFailed")
                    )}
                </div>
            )}
            {readable ? (
                <Review
                    busy={busy}
                    review={review}
                    scan={scan}
                    setDraft={setDraft}
                    keep={keep}
                    src={src}
                    covered={covered}
                />
            ) : (
                <PanelBody>
                    {failure ? (
                        failed(failure)
                    ) : (
                        // 読み終えた後と、盤の場所をそろえる。
                        <div className="flex py-2">
                            <ReadBoard sfen={EMPTY_SFEN} busy={busy} />
                        </div>
                    )}
                    <Credits />
                </PanelBody>
            )}
        </Panel>
    );
}

export function ImagePanel() {
    const { image, actions } = useBookViewer();
    const file = image?.file;
    const [source, setSource] = useState<{ file: File; url: string }>();
    // 画像を替えても、取ってきた読み取りの道具を使い回す。画像を読む ImageSession は、この後に初めて描かれる。
    const reader: Reader = useRef(null);
    useEffect(() => {
        const local = createBoardReader();
        reader.current = local;
        return () => local.dispose();
    }, []);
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
                reader={reader}
                replace={() => input.current?.click()}
            />
        </>
    );
}
