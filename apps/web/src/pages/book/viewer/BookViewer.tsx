import type { BookClient, BookSource, OpenBook } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookNotice } from "@shogi/ui/components/book/BookNotice";
import { useState, useSyncExternalStore } from "react";
import { HeaderNav } from "../../../components/HeaderNav";
import { PageHeader } from "../../../components/PageHeader";
import { NotStoredNotice } from "../added/NotStoredNotice";
import { useAnalysisSwitch } from "../analyze/useAnalysisSwitch";
import type { OpenFailure, OpenOptions } from "../BookPage";
import { ExportBadge } from "../export/ExportBadge";
import { useBookExport } from "../export/useBookExport";
import { ViewerGive } from "../give/ViewerGive";
import type { Draft, ImageReview } from "../image/reading";
import { APP_HEADER_HEIGHT, BOOK_GAP, rem } from "../layout";
import type { AfterOpen } from "../open/afterOpen";
import { openFailure as describeFailure } from "../open/failure";
import { OpenNotices } from "../open/OpenNotices";
import { bookName } from "../open/text";
import { useShowsTree } from "../tree/TreeArea";
import { useTreeView } from "../tree/useTreeView";
import { ViewSwitch } from "../tree/ViewSwitch";
import { covers, useBookLine } from "../useBookLine";
import { useBookView } from "../useBookView";
import {
    type BookView,
    backToKifu,
    backToOrigin,
    choose,
    chooseInOrigin,
    flip,
    goTo,
    openLine,
    openSimilar,
    previousLine,
    setPanel,
} from "../view";
import { AboutDialog } from "./AboutDialog";
import { BoardColumn } from "./BoardColumn";
import {
    type BoardMarks,
    type BoardOverride,
    BookViewerContext,
    type Notice,
    useBookViewer,
    type BookViewer as Viewer,
} from "./context";
import { useBookEntries } from "./entries";
import { FindSheet } from "./FindSheet";
import { HelpDialog } from "./HelpDialog";
import { PANEL_TITLE_HEIGHT } from "./Panel";
import { PanelArea } from "./PanelArea";
import { ReturnButtons } from "./ReturnButtons";
import { TitleRow } from "./TitleRow";
import { useBookKeys } from "./useBookKeys";
import { useBookLayout, useNoticeRoom } from "./useBookLayout";
import { useCameFrom } from "./useCameFrom";
import { ViewerMenu } from "./ViewerMenu";

/** 幅 1160px 未満の表題の行に出す入口の数。 */
const SHORT_ENTRIES = 2;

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

interface ScreenProps {
    marks: BoardMarks | null;
    override: BoardOverride | null;
    preview: string | null;
    notice: { id: number; notice: Notice } | null;
    onDismiss: () => void;
}

function BookScreen({ marks, override, preview, notice, onDismiss }: ScreenProps) {
    const viewer = useBookViewer();
    const { book, layout, view, actions } = viewer;
    const [dialog, setDialog] = useState<"about" | "help" | null>(null);
    const entries = useBookEntries();
    const cameFrom = useCameFrom();
    const exporting = useBookExport(viewer);
    const analysis = useAnalysisSwitch(viewer, exporting.running);
    const tree = useTreeView(viewer.line[0].sfen);
    const showsTree = useShowsTree(tree);
    useBookKeys(viewer, {
        tree: showsTree,
        disabled: override !== null,
        onAnalysis: analysis.toggle,
        onHelp: () => setDialog("help"),
    });

    const phone = layout.kind === "phone";
    const beside = layout.kind === "wide" || layout.kind === "middle";
    const name = bookName(book);
    const shownEntries = layout.kind === "wide" ? entries : entries.slice(0, SHORT_ENTRIES);
    const menu = (
        <ViewerMenu
            entries={phone ? [] : entries.slice(shownEntries.length)}
            exporting={exporting}
            onAbout={() => setDialog("about")}
            onHelp={() => setDialog("help")}
        />
    );
    const browsing = view.panel === "moves" || view.panel === "analyze";
    // 足した手の欄は、同じことを欄の中に出している。
    const notStored = viewer.state.additions.unkept && view.panel !== "added";
    // スマホで押すまで残る知らせは下端に出し、欄をその分低くする。
    const lowers = phone && (notice ? notice.notice.persistent : notStored);
    // 下端にボタンを持つ欄では、知らせで覆わない。スマホでは題の下に、ほかでは題の右の空きに出す。
    const onTop = !browsing && !lowers && (phone || view.panel !== "added");
    const notices = (
        <div
            className={cn(
                "z-30",
                phone
                    ? onTop
                        ? "absolute inset-x-2"
                        : "fixed inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))]"
                    : [
                          "absolute w-max min-w-80 max-w-96",
                          onTop ? "top-0.5 right-12" : "right-0 bottom-0",
                      ],
            )}
            style={
                phone && onTop
                    ? { top: rem(APP_HEADER_HEIGHT + PANEL_TITLE_HEIGHT + 8) }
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
    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/", hideOnMobile: true },
                    { label: t("bookPage.open.title"), to: "/book", hideOnMobile: true },
                    // 幅が足りないと 3 段とも読めなくなる。名前はすぐ下の表題にもある。
                    ...(phone && cameFrom
                        ? [{ label: cameFrom.label, action: cameFrom, back: true }]
                        : phone || layout.kind === "wide"
                          ? [{ label: name }]
                          : []),
                ]}
                // ファイルの名前を、タブとブラウザの履歴に残さない。
                documentTitle={t("bookPage.open.title")}
                right={
                    phone ? (
                        // 左の端の、メニューの入口の分は残す。
                        <div className="flex max-w-[calc(100%-2.5rem)] shrink-0 items-center gap-1">
                            <ReturnButtons />
                            <ViewSwitch tree={tree} />
                            <FindSheet entries={entries} />
                            {menu}
                        </div>
                    ) : (
                        <HeaderNav />
                    )
                }
            />
            {phone ? (
                <h1 className="sr-only">{name}</h1>
            ) : (
                <div className="mx-auto" style={{ width: rem(layout.contentWidth) }}>
                    <TitleRow
                        entries={shownEntries}
                        badge={
                            <ExportBadge
                                exporting={exporting}
                                onOpen={() => actions.setPanel("export")}
                            />
                        }
                        views={<ViewSwitch tree={tree} />}
                        menu={menu}
                    />
                </div>
            )}
            <main
                className={cn("mx-auto flex", !beside && "flex-col items-center")}
                style={{ width: rem(layout.contentWidth), gap: beside ? rem(BOOK_GAP) : 0 }}
            >
                <BoardColumn
                    analysis={analysis}
                    marks={marks}
                    override={override}
                    preview={preview}
                />
                {phone ? (
                    <PanelArea analysis={analysis} exporting={exporting} tree={tree} />
                ) : (
                    <div className="relative">
                        <PanelArea analysis={analysis} exporting={exporting} tree={tree} />
                        {notices}
                    </div>
                )}
            </main>
            {phone && notices}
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
    const [image, setImage] = useState<ImageReview | null>(null);
    const [placing, setPlacing] = useState<readonly Draft[]>([]);
    const [preview, setPreview] = useState<{ at: string; usi: string } | null>(null);
    const [marks, setBoardMarks] = useState<BoardMarks | null>(null);
    const [override, setBoardOverride] = useState<BoardOverride | null>(null);
    const [notice, setNotice] = useState<{ id: number; notice: Notice } | null>(null);
    const [reported, setReported] = useState(openFailure);

    const { sfen } = shown.current;
    // 行ごと替わると、マウスが離れた知らせは来ない。
    if (preview && preview.at !== sfen) setPreview(null);

    if (notice?.notice.until === view.panel) setNotice(null);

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
        open: (line, from, options) => update((now) => openLine(now, line, from, options)),
        openSimilar: (found, index) => update((now) => openSimilar(now, found, index)),
        previousLine: () => update(previousLine),
        backToKifu: () => update(backToKifu),
        backToOrigin: (ply) => update((now) => backToOrigin(now, ply)),
        chooseInOrigin: (usi, at) => update((now) => chooseInOrigin(now, usi, at)),
        setPanel: (panel) => update((now) => setPanel(now, panel)),
        openImage(file) {
            setImage({ file, unread: true });
            update((now) => setPanel(now, "image"));
        },
        flip: () => update(flip),
        notify,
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
        image,
        placing,
        failure: failure ?? state.failure,
        actions,
        setImage,
        setPlacing,
        setPreview: (usi) => setPreview(usi === null ? null : { at: sfen, usi }),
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
