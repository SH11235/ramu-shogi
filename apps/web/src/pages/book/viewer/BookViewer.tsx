import type { BookClient, BookSource, OpenBook } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookNotice } from "@shogi/ui/components/book/BookNotice";
import { useEffect, useState, useSyncExternalStore } from "react";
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
import { useCutNotice, useRecordOutcome } from "../give/useConclusion";
import { ViewerGive } from "../give/ViewerGive";
import type { ImageReview } from "../image/reading";
import { APP_HEADER_HEIGHT, BOOK_GAP, rem } from "../layout";
import { useMoveTable } from "../moves/useMoveTable";
import type { AfterOpen } from "../open/afterOpen";
import { openFailure as describeFailure } from "../open/failure";
import { OpenNotices } from "../open/OpenNotices";
import { NOT_PLACED } from "../place/placement";
import { useSimilarAsk } from "../similar/ask";
import { useShowsTree } from "../tree/TreeArea";
import { useTreeView } from "../tree/useTreeView";
import { covers, useBookLine } from "../useBookLine";
import { useBookView } from "../useBookView";
import {
    type BookView,
    backToOpened,
    backToOrigin,
    choose,
    flip,
    goTo,
    isAway,
    isBrowsing,
    isUntouched,
    openLine,
    openSimilar,
    setPanel,
} from "../view";
import { AboutDialog } from "./AboutDialog";
import { BoardColumn } from "./BoardColumn";
import { BookTitle } from "./BookTitle";
import {
    type BoardMarks,
    type BoardOverride,
    BookViewerContext,
    type Notice,
    useBookViewer,
    type BookViewer as Viewer,
} from "./context";
import { FindSheet } from "./FindSheet";
import { HelpDialog } from "./HelpDialog";
import { PANEL_TITLE_HEIGHT } from "./Panel";
import { besideLine, PanelArea } from "./PanelArea";
import { ReturnButton } from "./ReturnButton";
import { TitleRow } from "./TitleRow";
import { useBookKeys } from "./useBookKeys";
import { useBookLayout, useNoticeRoom } from "./useBookLayout";
import { useWayBack } from "./useWayBack";
import { ViewerMenu } from "./ViewerMenu";

interface BookViewerProps {
    client: BookClient;
    book: OpenBook;
    after: AfterOpen;
    initial: BookView;
    /** 続けて別の定跡を開こうとして、開けなかった。 */
    openFailure: OpenFailure | null;
    onOpen: (source: BookSource, options?: OpenOptions) => Promise<void>;
    /** 開く前の画面へ。`next` があれば、前に開いたその定跡へ。 */
    onClose: (next?: string) => void;
}

/** 評価値の替わった手を光らせておく時間。 */
const CHANGED_MS = 2000;

interface ScreenProps {
    marks: BoardMarks | null;
    override: BoardOverride | null;
    preview: string | null;
    notice: { id: number; notice: Notice } | null;
    onDismiss: () => void;
}

function BookScreen({ marks, override, preview, notice, onDismiss }: ScreenProps) {
    const viewer = useBookViewer();
    const { layout, view } = viewer;
    const [dialog, setDialog] = useState<"about" | "help" | null>(null);
    const way = useWayBack();
    useCutNotice();
    const exporting = useBookExport(viewer);
    const analysis = useAnalysisSwitch(viewer, exporting.running);
    // 取れなかったときに別のものを選んだら、そのまま検討を始める。
    const { openEvaluators, askEvaluator, evaluatorDialog } = useEvaluatorDialog(
        (first) => (first || analysis.failed) && analysis.start(),
    );
    const [reader, setReader] = useState(NOTHING_READ);
    const table = useMoveTable(analysis, reader.readings);
    const tree = useTreeView(viewer.line[0].sfen);
    const showsTree = useShowsTree(tree);
    useBookKeys(viewer, {
        // 数字は順位と同じにする。先頭に出る、定跡に無い棋譜の手は数えない。
        rows: table.rows.slice(table.leaves ? 1 : 0).map(({ usi }) => usi),
        tree: showsTree,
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
    // スマホで押すまで残る知らせは下端に出し、欄をその分低くする。
    const lowers = phone && (notice ? notice.notice.persistent : notStored);
    // 下端にボタンを持つ欄では、知らせで覆わない。スマホでは題の下に、ほかでは題の右の空きに出す。
    const onTop = !browsing && !lowers && !besideLine(viewer);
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
                          onTop ? "top-0.5 right-12 max-w-96" : "right-0 bottom-0 max-w-full",
                      ],
                // 押す物の無い知らせは、下の盤を押せるままにする。
                onBoard && !notice.notice.action && "pointer-events-none",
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
    // 似た局面を見比べている間は、矢印の手の並ぶ表も木も出ていない。
    const compares = asked && !showsTree && !table.reads;
    const drawsArrows = !viewer.loading && !compares;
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
                // ファイルの名前を、タブとブラウザの履歴に残さない。
                documentTitle={t("bookPage.open.title")}
                right={
                    phone ? (
                        <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
                            <div className="flex min-w-0 flex-1">
                                <BookTitle returns={way !== null} />
                            </div>
                            {way && <ReturnButton {...way} />}
                            <FindSheet />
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
                    arrows={
                        // 検討の間の塗った矢印は、いつも今の読みの最善を指す。
                        drawsArrows
                            ? {
                                  best: table.best,
                                  // 薦める手と見比べる印。1 本だけだと、薦める手に見える。
                                  played: table.best && table.played,
                                  preview: table.reads ? null : preview,
                              }
                            : null
                    }
                    marks={marks}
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
    openFailure,
    onOpen,
    onClose,
}: BookViewerProps) {
    const state = useSyncExternalStore(book.subscribe, book.getState);
    const { view, latestView, update } = useBookView(book, initial);
    const { probe, layout } = useBookLayout();
    const room = useNoticeRoom(layout);
    const { moves: shownMoves, failure, ...shown } = useBookLine(book, view, state.additions);
    const record = useRecordOutcome(view, shown.line);
    const [image, setImage] = useState<ImageReview | null>(null);
    const [placing, setPlacing] = useState(NOT_PLACED);
    const [preview, setPreview] = useState<{ at: string; usi: string } | null>(null);
    const [marks, setBoardMarks] = useState<BoardMarks | null>(null);
    const [override, setBoardOverride] = useState<BoardOverride | null>(null);
    const [notice, setNotice] = useState<{ id: number; notice: Notice } | null>(null);
    const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
    const [reported, setReported] = useState(openFailure);
    /** 開いたときに出ていた手順。 */
    const [firstLine] = useState(initial.line);

    const { sfen } = shown.current;
    // 行ごと替わると、マウスが離れた知らせは来ない。
    if (preview && preview.at !== sfen) setPreview(null);

    if (notice?.notice.until === view.panel) setNotice(null);

    useEffect(() => {
        if (changed.size === 0) return;
        const timer = setTimeout(() => setChanged(new Set()), CHANGED_MS);
        return () => clearTimeout(timer);
    }, [changed]);

    const notify = (next: Notice) => setNotice((old) => ({ id: (old?.id ?? 0) + 1, notice: next }));
    if (reported !== openFailure) {
        setReported(openFailure);
        if (openFailure) {
            const { code, source } = openFailure;
            const { text, recovery } = describeFailure(code, source.kind);
            const reload = {
                label: t("bookPage.viewer.reload"),
                onSelect: () => window.location.reload(),
            };
            notify({
                message: text,
                action: recovery === "reload" ? reload : undefined,
                persistent: true,
            });
        }
    }

    /** `line` で画面に出ている手。描き直す前に手順が替わっていれば、延ばした先は無い。 */
    const shownIn = ({ line }: BookView) =>
        covers({ request: view.line, moves: shownMoves }, line) ? shownMoves : line.moves;

    const actions: Viewer["actions"] = {
        goTo: (ply) => update((now) => goTo(now, ply, shownIn(now))),
        choose(usi, at, then) {
            setPreview(null);
            update((now) => choose(now, usi, shownIn(now), at, then));
        },
        open(line, from, options) {
            // 入口で画像や駒を並べる欄を選んだら、後ろに出ているだけの手順へは戻らない。
            const isBehind = !isAway(view) || view.line === firstLine;
            const opens = (after.given?.image != null && isBehind) || isUntouched(view);
            const show = (found: Received) => {
                const received = { ...found, options: { ...options, ...found.options } };
                const at = opens ? asOpened(received) : received;
                update((now) => openLine(now, at.line, at.from, at.options));
            };
            const asGiven: Received = { line, from, options: {} };
            const isPosition = line.moves.length === 0 && (from === "image" || from === "placed");
            if (!isPosition) return show(asGiven);
            locate(book, line, from).then(show, () => show(asGiven));
        },
        openSimilar: (found, index) => update((now) => openSimilar(now, found, index)),
        backToOpened: () => update(backToOpened),
        backToOrigin: (ply) => update((now) => backToOrigin(now, ply)),
        setPanel: (panel) => update((now) => setPanel(now, panel)),
        openImage(file) {
            setImage({ file, unread: true });
            update((now) => setPanel(now, "image"));
        },
        flip: () => update(flip),
        notify,
        markChanged: (keys) => setChanged(new Set(keys)),
        openBook: (source, { keepView, view: chosen, left } = {}) =>
            onOpen(source, { view: keepView ? latestView() : chosen, left }),
        returnTo: onClose,
        closeBook: () => onClose(),
    };

    const viewer: Viewer | null = layout && {
        ...shown,
        client,
        book,
        after,
        state,
        view,
        layout,
        record,
        image,
        placing,
        changed,
        failure: failure ?? state.failure,
        actions,
        setImage,
        setPlacing,
        setPreview: (usi) =>
            setPreview((old) => {
                if (usi === null) return null;
                return old?.at === sfen && old.usi === usi ? old : { at: sfen, usi };
            }),
        setBoardMarks,
        setBoardOverride,
    };
    return (
        <div
            className="relative w-full overflow-hidden"
            style={{ height: layout ? rem(layout.pageHeight + room.page) : undefined }}
        >
            {/* バーの出入りで変わらない窓の高さ (svh) を測る。 */}
            <div
                ref={probe}
                aria-hidden
                className="pointer-events-none invisible absolute top-0 left-0 h-svh w-full"
            />
            {viewer && (
                <BookViewerContext value={viewer}>
                    <ViewerGive>
                        <BookScreen
                            marks={marks}
                            override={override}
                            preview={preview?.usi ?? null}
                            notice={notice}
                            onDismiss={() => setNotice(null)}
                        />
                    </ViewerGive>
                </BookViewerContext>
            )}
        </div>
    );
}
