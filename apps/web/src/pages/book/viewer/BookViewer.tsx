import type { BookClient, BookSource, OpenBook } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookNotice } from "@shogi/ui/components/book/BookNotice";
import {
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import { HeaderNav } from "../../../components/HeaderNav";
import { PageHeader } from "../../../components/PageHeader";
import { AddedButton } from "../added/AddedButton";
import { NotStoredNotice } from "../added/NotStoredNotice";
import { BookReading } from "../analyze/BookReading";
import { NOTHING_READ } from "../analyze/reader";
import { useAnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { useEvaluatorDialog } from "../analyze/useEvaluatorDialog";
import type { OpenFailure, OpenOptions } from "../BookPage";
import { useBookExport } from "../export/useBookExport";
import { asOpened, locate, type Received } from "../give/receive";
import { useRecordOutcome } from "../give/useConclusion";
import { ViewerGive } from "../give/ViewerGive";
import type { ImageReview } from "../image/reading";
import { APP_HEADER_HEIGHT, BOOK_GAP, rem, shownRule } from "../layout";
import { useMoveTable } from "../moves/useMoveTable";
import type { AfterOpen } from "../open/afterOpen";
import { openFailure as describeFailure } from "../open/failure";
import { OpenNotices } from "../open/OpenNotices";
import { viewName } from "../open/text";
import { NOT_PLACED, startPlacing } from "../place/placement";
import { type Boards, carryOver, usePlacing } from "../place/usePlacing";
import { SAMPLE_ID } from "../sample";
import { useSimilarAsk } from "../similar/ask";
import { useShowsTree } from "../tree/TreeArea";
import { markOf, type TreeView, useTreeView } from "../tree/useTreeView";
import { covers, useBookLine } from "../useBookLine";
import { useBookView } from "../useBookView";
import {
    type BookView,
    backTo,
    behindFound,
    choose,
    flip,
    goBack,
    goTo,
    isBrowsing,
    isOnFound,
    isUntouched,
    newMark,
    openImage,
    openLine,
    openSimilar,
    setPanel,
} from "../view";
import { AboutDialog } from "./AboutDialog";
import { BoardColumn } from "./BoardColumn";
import { BookTitle } from "./BookTitle";
import {
    type BoardOverride,
    BookViewerContext,
    type Notice,
    type SimilarRequest,
    useBookViewer,
    type BookViewer as Viewer,
} from "./context";
import { FindMenu } from "./FindMenu";
import { HelpDialog } from "./HelpDialog";
import { PANEL_TITLE_HEIGHT } from "./Panel";
import { besideLine, coversPage, PanelArea } from "./PanelArea";
import { ReturnButton } from "./ReturnButton";
import { TitleRow } from "./TitleRow";
import { useBookKeys } from "./useBookKeys";
import { useBookLayout, useNoticeRoom } from "./useBookLayout";
import { useWayBack } from "./useWayBack";
import { ViewerMenu } from "./ViewerMenu";

/** 定跡を開き直しても、開く前の画面から戻ってきても、引き継ぐもの。 */
export interface ViewerWork {
    boards: Boards;
    image: ImageReview | null;
    similar: SimilarRequest | null;
    /** 駒を並べる欄を、最後に出していたときの盤の向き。 */
    flipped: boolean;
}

interface BookViewerProps {
    client: BookClient;
    book: OpenBook;
    after: AfterOpen;
    initial: BookView;
    /** 前の画面から引き継ぐもの。 */
    work?: ViewerWork;
    /** 開き直しているか、続けて別の定跡を開いている。 */
    opening: Viewer["opening"];
    /** 続けて別の定跡を開こうとして、開けなかった。 */
    openFailure: OpenFailure | null;
    onOpen: (source: BookSource, options?: OpenOptions) => Promise<void>;
    /** 開く前の画面へ。 */
    onClose: () => void;
    /** この画面が片付いた。 */
    onLeave: (work: ViewerWork) => void;
}

interface ShownNotice {
    id: number;
    notice: Notice;
    /** 開き直そうとして、開けなかった知らせ。 */
    ofOpening: boolean;
}

/** タブの題。付属の定跡の局面なら、いくつも開いたときに見分けられるようにする。ファイルと棋譜の名前は残さない。 */
function tabTitle({ book, view }: Pick<Viewer, "book" | "view">): string {
    if (book.id !== SAMPLE_ID || view.given || view.opened.from !== "book") {
        return t("bookPage.open.title");
    }
    return t("bookPage.viewer.tabTitle", { name: viewName(view, book), n: view.ply });
}

/** 評価値の替わった手を光らせておく時間。 */
const CHANGED_MS = 2000;

interface ScreenProps {
    tree: TreeView;
    override: BoardOverride | null;
    notice: { id: number; notice: Notice } | null;
    onDismiss: () => void;
}

function BookScreen({ tree, override, notice, onDismiss }: ScreenProps) {
    const viewer = useBookViewer();
    const { layout, view, preview } = viewer;
    const [dialog, setDialog] = useState<"about" | "help" | null>(null);
    const way = useWayBack();
    const exporting = useBookExport(viewer);
    const analysis = useAnalysisSwitch(viewer, exporting.running);
    // 取れなかったときに別のものを選んだら、そのまま検討を始める。
    const { openEvaluators, askEvaluator, evaluatorDialog } = useEvaluatorDialog(
        (first) => (first || analysis.failed) && analysis.start(),
    );
    const [reader, setReader] = useState(NOTHING_READ);
    const showsTree = useShowsTree(tree);
    const above = viewer.record ? layout.moveRow : 0;
    const table = useMoveTable(
        analysis,
        reader.readings,
        shownRule(layout, showsTree ? layout.panelHeight : layout.movesHeight, above),
        `${markOf(view)} ${showsTree}`,
    );
    // 行の足した手を取り消すと、マウスが動くまで、無くなった行の手を見たままになる。
    const isListed = table.rows.some(({ usi }) => usi === preview) || preview === table.played;
    useBookKeys(viewer, {
        // 数字は順位と同じにする。先頭に出る、定跡に無い棋譜の手は数えない。
        rows: table.rows.slice(table.leaves ? 1 : 0).map(({ usi }) => usi),
        restOf: showsTree ? tree.restOf : undefined,
        disabled: override !== null,
        onAnalysis: analysis.toggle,
        onHelp: () => setDialog("help"),
    });

    const phone = layout.kind === "phone";
    const beside = layout.kind === "wide" || layout.kind === "middle";
    const menu = (
        <ViewerMenu
            exporting={exporting}
            onEvaluators={openEvaluators}
            onAbout={() => setDialog("about")}
            onHelp={() => setDialog("help")}
        />
    );
    const browsing = isBrowsing(view);
    // 足した手の欄は、同じことを欄の中に出している。
    const notStored = viewer.state.additions.unkept && view.panel !== "added";
    // スマホで押す物のある知らせは、盤を隠さないように下端に出し、欄をその分低くする。
    const lowers = phone && (notice ? notice.notice.persistent || notice.notice.action : notStored);
    // 下端にボタンを持つ欄では、知らせで覆わない。スマホでは題の下に、ほかでは題の右の空きに出す。
    const onTop = !browsing && !lowers && (phone ? coversPage(viewer) : !besideLine(viewer));
    // スマホで見ている間の、すぐ消える知らせは、次の手の行も帯のボタンも隠さないように、盤の上端に重ねる。
    const onBoard = phone && browsing && notice !== null && !lowers;
    const notices = (
        <div
            className={cn(
                "z-30",
                phone
                    ? onTop
                        ? "absolute inset-x-2"
                        : onBoard
                          ? "absolute inset-x-2"
                          : "fixed inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))]"
                    : [
                          "absolute w-max min-w-80",
                          onTop
                              ? "top-0.5 right-12 max-w-96"
                              : // 欄の下を空けてある幅では、行に重ねない。
                                cn(
                                    "right-0 max-w-full",
                                    layout.kind === "wide" ? "top-full mt-2" : "bottom-0",
                                ),
                      ],
                // 押す物の無い知らせは、下を押せるままにする。
                phone && notice !== null && !lowers && "pointer-events-none",
            )}
            style={
                phone && (onTop || onBoard)
                    ? { top: rem(APP_HEADER_HEIGHT + (onTop ? PANEL_TITLE_HEIGHT + 8 : 4)) }
                    : undefined
            }
        >
            {notice ? (
                <BookNotice key={notice.id} {...notice.notice} onDismiss={onDismiss} />
            ) : (
                notStored && <NotStoredNotice />
            )}
            <OpenNotices hidden={notice !== null || notStored || !browsing} />
        </div>
    );
    const area = { analysis, reader, table, exporting, tree };
    // 候補手が届くまでは、前の局面の手が残っている。
    const { asked } = useSimilarAsk();
    // 似た局面を見比べている間は、矢印の手の行が出ていない。
    const compares = asked && !table.reads;
    const drawsMoves = !viewer.loading && !compares;
    return (
        <>
            {analysis.open && (
                <BookReading
                    analysis={analysis}
                    wants={table.wants}
                    onState={setReader}
                    onUndecided={askEvaluator}
                />
            )}
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/", hideOnMobile: true },
                    { label: t("bookPage.open.title"), to: "/book", hideOnMobile: true },
                ]}
                documentTitle={tabTitle(viewer)}
                right={
                    phone ? (
                        <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
                            <div className="flex min-w-0 flex-1">
                                <BookTitle way={way} />
                            </div>
                            {way && <ReturnButton {...way} />}
                            <FindMenu />
                            {menu}
                        </div>
                    ) : (
                        <HeaderNav />
                    )
                }
            />
            {!phone && (
                <div className="mx-auto" style={{ width: rem(layout.contentWidth) }}>
                    <TitleRow added={<AddedButton exporting={exporting} />} menu={menu} />
                </div>
            )}
            <main
                className={cn("mx-auto flex", !beside && "flex-col items-center")}
                style={{ width: rem(layout.contentWidth), gap: beside ? rem(BOOK_GAP) : 0 }}
            >
                <BoardColumn
                    moves={
                        // 検討の間の矢印は、いつも今の読みの最善を指す。
                        drawsMoves
                            ? {
                                  best: table.best,
                                  played: table.played,
                                  preview: table.reads || !isListed ? null : preview,
                              }
                            : null
                    }
                    override={override}
                />
                {phone ? (
                    <PanelArea {...area} />
                ) : (
                    <div className="relative">
                        <PanelArea {...area} />
                        {notices}
                    </div>
                )}
            </main>
            {phone && notices}
            {evaluatorDialog}
            <AboutDialog open={dialog === "about"} onClose={() => setDialog(null)} />
            <HelpDialog open={dialog === "help"} onClose={() => setDialog(null)} />
        </>
    );
}

/** 開いた定跡の画面。 */
export function BookViewer({
    client,
    book,
    after,
    initial,
    work,
    opening,
    openFailure,
    onOpen,
    onClose,
    onLeave,
}: BookViewerProps) {
    const state = useSyncExternalStore(book.subscribe, book.getState);
    const [image, saveImage] = useState<ImageReview | null>(
        work?.image ?? after.given?.image ?? null,
    );
    const { view, latestView, update } = useBookView(book, initial, image?.id ?? null);
    const { probe, layout } = useBookLayout();
    const room = useNoticeRoom(layout);
    const { moves: shownMoves, failure, ...shown } = useBookLine(book, view, state.additions);
    const record = useRecordOutcome(view, shown.line);
    // 開き直すと、前の画面が片付くときに記録が消える。その前の、初めの描画で読む。
    const tree = useTreeView(book.id, view);
    const { placing, boards, setPlacing, ...placed } = usePlacing(
        () => work?.boards ?? { now: NOT_PLACED, sources: new Map() },
    );
    // 履歴から欄が出たときも、開いたときと同じに、見ていた局面から始める。
    if (view.panel === "place" && placing === NOT_PLACED) {
        setPlacing(startPlacing(placing, shown.current.position));
    }
    const [similar, setSimilar] = useState(work?.similar ?? null);
    const latest = useRef<ViewerWork>({
        boards,
        image,
        similar,
        flipped: work?.flipped ?? false,
    });
    const places = view.panel === "place";
    useLayoutEffect(() => {
        const flipped = places ? view.flipped : latest.current.flipped;
        latest.current = { boards, image, similar, flipped };
    }, [boards, image, similar, places, view.flipped]);
    const setImage: typeof saveImage = (change) => {
        saveImage(change);
        // 画面ごと片付くときに欄が残す分は、描き直しが来ないので、引き継ぐものへも直に入れる。
        const now = typeof change === "function" ? change(latest.current.image) : change;
        latest.current = { ...latest.current, image: now };
    };
    const onUnmount = useEffectEvent(() => onLeave(latest.current));
    useEffect(() => () => onUnmount(), []);
    const [preview, setPreview] = useState<{ at: string; usi: string } | null>(null);
    const [override, setBoardOverride] = useState<BoardOverride | null>(null);
    const [notice, setNotice] = useState<ShownNotice | null>(null);
    const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
    const [reported, setReported] = useState(openFailure);
    const entering = view.startsInPanel === true;

    const { sfen } = shown.current;
    // 行ごと替わると、マウスが離れた知らせは来ない。
    if (preview && preview.at !== sfen) setPreview(null);
    if (similar && similar.at !== sfen) setSimilar(null);

    if (notice?.notice.until === view.panel) setNotice(null);

    useEffect(() => {
        if (changed.size === 0) return;
        const timer = setTimeout(() => setChanged(new Set()), CHANGED_MS);
        return () => clearTimeout(timer);
    }, [changed]);

    const notify = (next: Notice, ofOpening = false) =>
        setNotice((old) => ({ id: (old?.id ?? 0) + 1, notice: next, ofOpening }));
    if (reported !== openFailure) {
        setReported(openFailure);
        if (openFailure) {
            const { code, source } = openFailure;
            const { text, recovery } = describeFailure(code, source.kind);
            const reload = {
                label: t("bookPage.viewer.reload"),
                onSelect: () => window.location.reload(),
            };
            const action = recovery === "reload" ? reload : undefined;
            notify({ message: text, action, persistent: true }, true);
        } else {
            // もう一度開き始めた。前の失敗を、開き直しの進みと並べない。
            setNotice((now) => (now?.ofOpening ? null : now));
        }
    }

    /** `line` で画面に出ている手。描き直す前に手順が替わっていれば、延ばした先は無い。 */
    const shownIn = ({ line }: BookView) =>
        covers({ request: view.line, moves: shownMoves }, line) ? shownMoves : line.moves;

    /** いまの画像から、`before` の画面で、印 `given` の局面を開いた。 */
    function keepOpener(given: string | null, before: BookView) {
        const id = image?.id;
        if (!given) return;
        setImage((now) =>
            now?.id === id && now
                ? { ...now, openers: new Map(now.openers).set(given, before) }
                : now,
        );
    }

    /** いまの画像から開いた局面の手順の上にいれば、開く直前の画面。 */
    const openerOf = (at: BookView) =>
        isOnFound(at, "image") ? image?.openers?.get(at.opened.given ?? "") : undefined;

    const actions: Viewer["actions"] = {
        goTo: (ply) => update((now) => goTo(now, ply, shownIn(now))),
        choose(usi, at, then, rest) {
            setPreview(null);
            update((now) => choose(now, usi, shownIn(now), at, then, rest));
        },
        open(line, from, options) {
            const show = (found: Received) => {
                const received = { ...found, options: { ...options, ...found.options } };
                // まだ何も見ていなければ、後ろに出ているだけの初めの局面へは戻らない。
                const at = isUntouched(view) ? asOpened(received) : received;
                const before = latestView();
                update((now) => openLine(now, at.line, at.from, at.options));
                if (at.from === "placed") placed.opened(latestView(), before);
                if (at.from === "image") keepOpener(latestView().opened.given, before);
            };
            const asGiven: Received = { line, from, options: {} };
            const isPosition = line.moves.length === 0 && (from === "image" || from === "placed");
            // 定跡から引いた手順なら、もう一度は引かない。待つ間に、別の操作が入る。
            if (!isPosition || options?.given) return show(asGiven);
            locate(book, line, from).then(show, () => show(asGiven));
        },
        openSimilar: (found, index) => update((now) => openSimilar(now, found, index)),
        goBack() {
            const source = placed.sourceOf(latestView());
            if (source) {
                placed.goBackTo(source);
                return update((now) => setPanel(behindFound(now, source.before), "place"));
            }
            const opener = openerOf(latestView());
            update((now) =>
                image && opener ? openImage(behindFound(now, opener), image.id) : goBack(now),
            );
        },
        backToOrigin: (ply) => update((now) => backTo(now, ply)),
        setPanel(panel) {
            if (panel === "place") setPlacing((now) => startPlacing(now, shown.current.position));
            update((now) => setPanel(now, panel));
        },
        closePanel: () => (entering ? onClose() : update((now) => setPanel(now, "moves"))),
        openImage(file) {
            const id = newMark();
            setImage({ id, file, unread: true });
            update((now) => openImage(now, id));
        },
        flip: () => update(flip),
        notify: (next) => notify(next),
        settleNotice: () => setNotice((now) => (now?.notice.persistent ? now : null)),
        markChanged: (keys) => setChanged(new Set(keys)),
        openBook(source, { keepView, view: chosen } = {}) {
            // いまの手順で開くファイルは、この画面で作ったものだけ。
            const kept = keepView ? latestView() : chosen;
            const carry = () => ({
                ...latest.current,
                view: latestView(),
                boards: carryOver(latest.current.boards),
            });
            return onOpen(source, {
                view: kept,
                carry: keepView ? carry : undefined,
                made: source.kind === "file" && !!kept,
            });
        },
        closeBook: onClose,
    };

    const viewer: Viewer | null = layout && {
        ...shown,
        client,
        book,
        after,
        state,
        view,
        entering,
        layout,
        record,
        image,
        placing,
        returnsTo: placed.sourceOf(view) ? "place" : openerOf(view) ? "image" : null,
        changed,
        failure: failure ?? state.failure,
        opening,
        actions,
        similar,
        setImage,
        setPlacing,
        setSimilar,
        preview: preview?.at === sfen ? preview.usi : null,
        setPreview: (usi) =>
            setPreview((old) => {
                if (usi === null) return null;
                return old?.at === sfen && old.usi === usi ? old : { at: sfen, usi };
            }),
        setBoardOverride,
    };
    return (
        <div
            className="relative w-full overflow-hidden"
            style={{ height: layout ? rem(layout.pageHeight + room.page) : undefined }}
        >
            {/* バーの出入りで変わらず、端末のホームの線にも重ならない高さを測る。 */}
            <div
                ref={probe}
                aria-hidden
                className="pointer-events-none invisible absolute top-0 left-0 h-[min(100svh,calc(100dvh-env(safe-area-inset-bottom)))] w-full"
            />
            {viewer && (
                <BookViewerContext value={viewer}>
                    <ViewerGive>
                        <BookScreen
                            tree={tree}
                            override={override}
                            notice={notice}
                            onDismiss={() => setNotice(null)}
                        />
                    </ViewerGive>
                </BookViewerContext>
            )}
        </div>
    );
}
