import { cn } from "@shogi/design-system";
import { getLocale, type SimpleMessageId, t } from "@shogi/i18n";
import type { CSSProperties, KeyboardEvent, ReactElement, ReactNode, RefObject } from "react";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { RamRunningIcon } from "../ram-running-icon";
import { MobileNavigation } from "../shogi-match/components/MobileNavigation";
import { useIsLandscapePhone, useMediaQuery } from "../shogi-match/hooks/useMediaQuery";
import {
    fitLandscapeBoard,
    fitMobileBoard,
    LANDSCAPE_COLUMN_GAP,
    type MobileHandPlacement,
    mobileCommentMaxHeight,
} from "./studyMobileBoardFit";

/**
 * スマートフォンの表示の切り替え。盤・局面の移動・局面の帯はどの表示でも同じ位置に置き、その下の
 * 欄だけを替える（表示を替えても操作の位置が動かないように）。欄は答える問いで分ける: この局面で
 * 何を指すか（候補手）、手順と変化（棋譜）、一局のどこを見直すか（グラフ）。切り替えは画面の上
 * （ブラウザの下端の操作に隠れない位置）に、名前の付いたタブで出す。
 */
export type StudyMobileTab = "candidates" | "moves" | "graph";

const MOBILE_TABS: { id: StudyMobileTab; label: SimpleMessageId }[] = [
    { id: "candidates", label: "study.mobileLayout.candidatesTab" },
    { id: "moves", label: "study.mobileLayout.movesTab" },
    { id: "graph", label: "study.mobileLayout.graphTab" },
];

/**
 * 表示の場所の左右の余白（px）。手送りの両端のボタンの当たりが送る領域の端で切れないように取り、
 * 外側の余白で打ち消す。
 */
const PANEL_BLEED = 4;

/** 要素の大きさを測り続ける callback ref を作る。 */
const observeSize =
    (update: (element: HTMLDivElement) => void) => (element: HTMLDivElement | null) => {
        if (!element) return;
        const run = () => update(element);
        run();
        const observer = new ResizeObserver(run);
        observer.observe(element);
        return () => observer.disconnect();
    };

/**
 * スマートフォンの画面の寸法。画面の高さちょうどに収める（ページを縦に送らない）ために、画面の
 * 上端の位置・表示の場所・グラフの場所を測り、盤のマスとグラフの高さを決める。
 */
export function useStudyMobileMeasure(isMobile: boolean) {
    // 上端の位置（アプリの見出しの高さ）は端末と表示で変わるので、測って残りの高さを決める。
    const rootRef = useRef<HTMLDivElement | null>(null);
    const [rootTop, setRootTop] = useState<number | null>(null);
    useLayoutEffect(() => {
        const root = rootRef.current;
        if (!isMobile || !root) return;
        const update = () => setRootTop(root.getBoundingClientRect().top + window.scrollY);
        update();
        window.addEventListener("resize", update);
        return () => window.removeEventListener("resize", update);
    }, [isMobile]);
    // 表示の場所と、グラフの表示でグラフに使える場所の大きさ（グラフの場所はグラフの表示のときだけ
    // あるので、付いた要素をそのつど測る）。
    const [panel, setPanel] = useState<{ width: number; height: number } | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const measurePanel = (element: HTMLDivElement) => {
        const width = element.clientWidth - 2 * PANEL_BLEED;
        const height = element.clientHeight;
        if (width <= 0 || height === 0) return;
        setPanel((prev) =>
            prev?.width === width && prev.height === height ? prev : { width, height },
        );
    };
    const onRootPlaced = useEffectEvent(() => {
        if (panelRef.current) measurePanel(panelRef.current);
    });
    // 画面の高さが決まると表示の場所の高さも変わる。大きさの監視は描いたあとに届くので、盤が一度小さく
    // 出ないよう、描く前に測り直す。
    useLayoutEffect(() => {
        if (rootTop !== null) onRootPlaced();
    }, [rootTop]);
    const [graphSlotHeight, setGraphSlotHeight] = useState<number | null>(null);
    // ブラウザの操作の帯が縮んで、いまの画面（dvh）が帯の出ている画面（svh）より高くなった分。
    // 全体はいまの画面いっぱいに広げ、増えた分は盤の下の欄に回す（盤の大きさは帯の出入りで変えない）。
    const [barsSlack, setBarsSlack] = useState(0);
    const [headHeight, setHeadHeight] = useState(0);
    // 縦に持った画面でも、キーボードが出て高さが減ると横長になる。盤と欄の 2 列が入る幅のときだけ並べる。
    const isSideBySide = useMediaQuery("(min-width: 560px)");
    const isLandscape = useIsLandscapePhone() && isSideBySide;
    const boardHeight = (panel?.height ?? 0) - barsSlack;
    const landscapeFit =
        panel !== null && isLandscape ? fitLandscapeBoard(panel.width, boardHeight) : null;
    const boardFit = landscapeFit ?? (panel && fitMobileBoard(panel.width, boardHeight));
    return {
        rootRef,
        rootTop,
        graphSlotHeight,
        /** 盤の右に操作と欄を並べているとき、右の列の左端の位置。縦に積むときは null。 */
        sideColumnLeft: landscapeFit && landscapeFit.boardWidth + LANDSCAPE_COLUMN_GAP,
        isLandscape,
        headHeight,
        boardFit,
        /** 移動の行の下に重ねるコメント欄の高さの上限。大きさを測るまでは null。 */
        commentMaxHeight:
            panel &&
            boardFit &&
            mobileCommentMaxHeight(panel.height, isLandscape ? headHeight : boardFit.boardHeight),
        observeHead: observeSize((element) => setHeadHeight(element.clientHeight)),
        observePanel: (element: HTMLDivElement | null) => {
            panelRef.current = element;
            return observeSize(measurePanel)(element);
        },
        observeBarsSlack: observeSize((element) => setBarsSlack(element.clientHeight)),
        observeGraphSlot: observeSize((element) => setGraphSlotHeight(element.clientHeight)),
    };
}

type StudyMobileMeasure = ReturnType<typeof useStudyMobileMeasure>;

/**
 * スマートフォンの画面。盤・局面の移動・局面の帯は画面の高さに収め、その下の欄に入らない分は欄の中を
 * 縦に送って見せる。欄の中身が変わっても盤の大きさと位置は変わらない。
 */
export function StudyMobileLayout({
    tab,
    onTabChange,
    measure,
    locked,
    lockedNotice,
    menu,
    leading,
    isReading,
    hasFullAnalysisProgress,
    saveStrip,
    renderBoard,
    boardSectionRef,
    nav,
    copyMenu,
    commentBox,
    showsComment,
    onBackToMainLine,
    positionBand,
    graphPanel,
    reviewList,
    moveList,
    candidatesPanel,
}: {
    tab: StudyMobileTab;
    onTabChange: (tab: StudyMobileTab) => void;
    measure: StudyMobileMeasure;
    locked: boolean;
    /** 編集を止めている理由（止めていないときは空）。 */
    lockedNotice: ReactNode;
    menu: ReactNode;
    /** 表示の切り替えの左に置くもの（アプリのメニューなど）。 */
    leading?: ReactNode;
    /**
     * 読んでいる（CPU を使っている）か。読んでいる様子と止める操作は候補手の欄にあるので、ほかの表示を
     * 開いている間は「候補手」のタブで知らせる。
     */
    isReading: boolean;
    /** グラフの進捗欄に走るラムが出るときは、タブに同じ絵を重ねない。 */
    hasFullAnalysisProgress: boolean;
    /** 表示の切り替えの下に出す、保存の状態の帯（出さないときは null）。 */
    saveStrip: ReactNode;
    /** 持ち駒を `handPlacement` の置き方で添えた盤。置き方は表示の場所の大きさで決まる。 */
    renderBoard: (handPlacement: MobileHandPlacement) => ReactNode;
    boardSectionRef: RefObject<HTMLDivElement | null>;
    nav: {
        index: number;
        total: number;
        onToStart: () => void;
        onBack: () => void;
        onForward: () => void;
        onToEnd: () => void;
        onBackTen: () => void;
        onForwardTen: () => void;
    };
    /** 「コピー・保存」（棋譜・局面の書き出し）。よく使うので、メニューとは別に置く。 */
    copyMenu: ReactNode;
    commentBox: ReactNode;
    showsComment: boolean;
    /** 変化を見ているときの「本譜に戻る」。本譜にいる間は null。 */
    onBackToMainLine: (() => void) | null;
    /** この局面の最善手・評価値と、読み方のグループ。どの表示でも局面の移動の下に出す。 */
    positionBand: ReactNode;
    graphPanel: ReactNode;
    /** グラフの下に並べる、見直す手の一覧。 */
    reviewList: ReactNode;
    moveList: ReactNode;
    candidatesPanel: ReactNode;
}): ReactElement {
    const { boardFit, isLandscape, sideColumnLeft, headHeight, commentMaxHeight } = measure;
    const hasShortCandidateLabel = getLocale() === "en";
    const selectTab = (next: StudyMobileTab): void => {
        // 棋譜・グラフの表示で送ったあとに切り替えても、どの表示も盤が同じ位置から始まるようにする。
        document.getElementById("study-tabpanel")?.scrollTo({ top: 0 });
        onTabChange(next);
    };
    const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
        const index = MOBILE_TABS.findIndex((item) => item.id === tab);
        const next =
            event.key === "ArrowRight"
                ? (index + 1) % MOBILE_TABS.length
                : event.key === "ArrowLeft"
                  ? (index - 1 + MOBILE_TABS.length) % MOBILE_TABS.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? MOBILE_TABS.length - 1
                      : -1;
        if (next < 0) return;
        // タブの上の矢印キーはタブの切り替えに使う（棋譜の移動にしない）。
        event.preventDefault();
        event.stopPropagation();
        selectTab(MOBILE_TABS[next].id);
        document.getElementById(`study-tab-${MOBILE_TABS[next].id}`)?.focus();
    };

    return (
        <div className="relative flex min-h-0 flex-1 flex-col gap-1.5">
            {/* 横に倒した画面では、右の列の上端に重ねて置く（盤を画面の高さいっぱいに描くため）。 */}
            <div
                ref={measure.observeHead}
                className={cn(
                    "flex shrink-0 flex-col gap-1.5",
                    isLandscape && "absolute top-0 right-0 z-10",
                    isLandscape && sideColumnLeft === null && "invisible",
                )}
                style={sideColumnLeft === null ? undefined : { left: sideColumnLeft }}
            >
                <div className="flex shrink-0 items-center gap-1">
                    {leading}
                    <div
                        role="tablist"
                        aria-label={t("study.mobileLayout.viewTabsLabel")}
                        // 等分で名前が収まれば等分にし、収まらない言語では長い名前のタブだけを文字の幅まで
                        // 広げる。英語の名前が並びきらない狭さでは、名前の幅で余りを分け合い、入らない
                        // 名前だけを省略して隣のボタンに重ねない。境目を em で決めるのは、既定の文字の
                        // 大きさを上げた環境でも文字と一緒に境目が動くようにするため。境目は、行の頭にメニューの
                        // ボタンを置いた分だけ広い幅に取る。
                        className={cn(
                            "grid min-w-0 flex-1 grid-cols-[repeat(3,minmax(max-content,1fr))] gap-1 rounded-lg border border-border bg-wafuu-washi-warm p-1 max-[26.25em]:grid-cols-[repeat(3,auto)] landscape-phone:max-[60em]:grid-cols-[repeat(3,auto)] landscape-phone:max-[60em]:gap-0.5",
                            hasShortCandidateLabel && "@container/study-tabs",
                        )}
                    >
                        {MOBILE_TABS.map((item) => (
                            <button
                                key={item.id}
                                id={`study-tab-${item.id}`}
                                type="button"
                                role="tab"
                                aria-selected={tab === item.id}
                                aria-controls="study-tabpanel"
                                tabIndex={tab === item.id ? 0 : -1}
                                onClick={() => selectTab(item.id)}
                                onKeyDown={handleTabKeyDown}
                                className={cn(
                                    "relative h-9 min-w-0 rounded-md px-1.5 text-sm font-medium max-[26.25em]:px-1 landscape-phone:max-[60em]:px-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    tab === item.id
                                        ? "bg-card text-wafuu-shu shadow-sm"
                                        : "text-wafuu-sumi-light hover:text-wafuu-sumi",
                                )}
                            >
                                {/* 文字だけを省略し、タブの通知は文字とは別の位置に出す。 */}
                                {item.id === "candidates" && hasShortCandidateLabel ? (
                                    <>
                                        <span className="block truncate @max-[12rem]/study-tabs:hidden">
                                            {t(item.label)}
                                        </span>
                                        <span className="hidden truncate @max-[12rem]/study-tabs:block">
                                            {t("study.mobileLayout.candidatesTabShort")}
                                            <span className="sr-only"> ({t(item.label)})</span>
                                        </span>
                                    </>
                                ) : (
                                    <span className="block truncate">{t(item.label)}</span>
                                )}
                                {item.id === "candidates" && isReading && tab !== "candidates" && (
                                    <>
                                        {tab === "graph" && hasFullAnalysisProgress ? (
                                            <span
                                                aria-hidden="true"
                                                className="absolute bottom-px left-1/2 size-1 -translate-x-1/2 rounded-full bg-current"
                                            />
                                        ) : (
                                            <RamRunningIcon className="absolute -top-3 -right-1" />
                                        )}
                                        <span className="sr-only">
                                            {t("study.mobileLayout.readingTabStatus")}
                                        </span>
                                    </>
                                )}
                            </button>
                        ))}
                    </div>
                    {copyMenu}
                    {menu}
                </div>
                {saveStrip}
            </div>
            <div
                ref={measure.observePanel}
                id="study-tabpanel"
                role="tabpanel"
                aria-labelledby={`study-tab-${tab}`}
                inert={locked}
                // 下の欄は中で送る。コメント欄が下の場所より高いときと、横向きなど盤が縮小の下限でも入らない
                // 高さでは、ここを縦に送る（切れて届かない操作を作らない）。
                // スクロールバーが幅を取る環境でも、その幅を常に空けておき、送りが出入りしても
                // 盤の大きさを行き来させない。
                className={cn(
                    "-mx-[4px] flex min-h-0 flex-1 px-[4px]",
                    isLandscape
                        ? "gap-2 overflow-hidden"
                        : "flex-col gap-1.5 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]",
                    locked && "opacity-70",
                )}
            >
                <div
                    // 測る前は、仮の大きさの盤を見せない（場所とフォーカスの順は保つ）。
                    className={cn(
                        "flex shrink-0 items-start justify-center overflow-hidden",
                        boardFit === null && "invisible",
                    )}
                    style={
                        boardFit === null
                            ? undefined
                            : {
                                  height: boardFit.boardHeight,
                                  width:
                                      sideColumnLeft === null
                                          ? undefined
                                          : sideColumnLeft - LANDSCAPE_COLUMN_GAP,
                              }
                    }
                >
                    <div
                        className="flex origin-top items-start justify-center"
                        style={
                            boardFit !== null && boardFit.scale < 1
                                ? { transform: `scale(${boardFit.scale})` }
                                : undefined
                        }
                    >
                        <div
                            ref={boardSectionRef}
                            className="flex flex-col gap-1"
                            style={
                                boardFit === null
                                    ? undefined
                                    : ({
                                          "--shogi-cell-size": `${boardFit.cellSize}px`,
                                      } as CSSProperties)
                            }
                        >
                            {renderBoard(boardFit?.handPlacement ?? "rows")}
                        </div>
                    </div>
                </div>
                <div
                    className={isLandscape ? "flex min-w-0 flex-1 flex-col gap-1.5" : "contents"}
                    style={isLandscape ? { paddingTop: headHeight + 6 } : undefined}
                >
                    {/* 局面の移動。どの表示でも盤のすぐ下（横に倒した画面では右の列の、表示の切り替えの
                    すぐ下）の同じ位置に置く。コメント欄は開いたときだけ、
                    この行の下に重ねる（開閉で画面が上下しない）。 */}
                    <div
                        className={cn(
                            "relative flex shrink-0 justify-center",
                            boardFit === null && "invisible",
                        )}
                    >
                        <MobileNavigation
                            className="min-w-0 flex-nowrap"
                            currentPly={nav.index}
                            totalPly={nav.total}
                            onToStart={nav.onToStart}
                            onBack={nav.onBack}
                            onForward={nav.onForward}
                            onToEnd={nav.onToEnd}
                            onBackTen={nav.onBackTen}
                            onForwardTen={nav.onForwardTen}
                            center={
                                // 変化を見ている間だけ、手数の場所を手数つきの「本譜へ」にする（行の幅も並びも変えない）。
                                onBackToMainLine !== null ? (
                                    <button
                                        type="button"
                                        aria-label={t("study.moveList.returnToMainLinePlyButton", {
                                            ply: nav.index,
                                            total: nav.total,
                                        })}
                                        onClick={onBackToMainLine}
                                        className="flex h-10 w-[3.25rem] flex-col items-center justify-center rounded-md border border-border bg-card text-xs leading-4 min-[375px]:w-[3.75rem] font-medium text-wafuu-ai transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                        <span className="whitespace-nowrap font-mono tabular-nums tracking-tighter text-wafuu-sumi">
                                            {nav.index}/{nav.total}
                                        </span>
                                        <span className="whitespace-nowrap">
                                            {t("study.mobileLayout.returnToMainLineButton")}
                                        </span>
                                    </button>
                                ) : undefined
                            }
                        />
                        <div
                            id="study-comment"
                            hidden={!showsComment}
                            // 欄は下の場所の高さまでにして中で送る（別の画面の変更との突き合わせなどで
                            // 高くなる）。下の場所が低すぎるときは下限の高さで出し、表示の場所ごと送る
                            // （欄の端まで送ったら外側へ送りを渡し、上の操作へ戻れるようにする）。
                            className="absolute inset-x-0 top-full z-20 mt-1.5 flex flex-col overflow-y-auto rounded-xl shadow-panel [&[hidden]]:hidden"
                            style={
                                commentMaxHeight === null
                                    ? undefined
                                    : { maxHeight: commentMaxHeight }
                            }
                        >
                            {commentBox}
                        </div>
                    </div>
                    {positionBand && <div className="shrink-0">{positionBand}</div>}
                    {tab === "graph" ? (
                        // 低い画面では、グラフの見出し（全体を解析）とグラフまでを見せ、一覧は欄の中を送る。
                        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain [@media(max-height:600px)]:gap-1">
                            {/* グラフを優先し、一覧は件数と 1 行目が見える高さを残して中で送る。解析の
                            結果が届いてもグラフの高さが変わらないよう、一覧の高さは中身で変えない。 */}
                            <div
                                ref={measure.observeGraphSlot}
                                // 低い画面では、下の件数の行が見えて、続きがあると分かる高さまで詰める。
                                className="min-h-[min(6.5rem,100%)] shrink-0 grow [@media(max-height:600px)]:min-h-[min(5.875rem,100%)]"
                            >
                                {graphPanel}
                            </div>
                            <div className="h-[max(5.3125rem,calc(100%-10.5rem))] shrink-0 overflow-y-auto overscroll-contain">
                                {reviewList}
                            </div>
                        </div>
                    ) : (
                        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain">
                            {tab === "moves" && moveList}
                            {tab === "candidates" && candidatesPanel}
                        </div>
                    )}
                </div>
            </div>
            {/* 押そうとしたボタンの位置を変えないよう、操作を止めた欄の下端に重ねる。 */}
            {lockedNotice && (
                <div
                    className="absolute inset-x-0 bottom-0 z-30"
                    style={sideColumnLeft === null ? undefined : { left: sideColumnLeft }}
                >
                    {lockedNotice}
                </div>
            )}
        </div>
    );
}
