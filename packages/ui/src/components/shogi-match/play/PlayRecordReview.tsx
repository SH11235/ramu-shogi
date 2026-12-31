/**
 * 端末に残した 1 局を、対局画面の外で見返す欄（盤・手送り・棋譜・AI の読み）。
 * 対局画面の終局後と同じ部品を使い、エンジンや対局の状態は持たない。
 */

import {
    createInitialPositionState,
    deriveLastMove,
    getPathToNode,
    type KifuNode,
    type Player,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { type PlayRecord, playRecordNames, playRecordTree } from "../../../record/playRecord";
import { cardVariants } from "../../card";
import { SECTION_TITLE_CLASS } from "../../heading-styles";
import { EvalChartIcon } from "../../line-icons";
import { MobileReviewActionButton } from "../../mobile-review-action";
import { StaticBoardView } from "../../static-board-view";
import { EvalGraph } from "../components/EvalGraph";
import { EvalGraphSheet } from "../components/EvalGraphSheet";
import { FlipBoardButton } from "../components/FlipBoardButton";
import { KIFU_NAV_STEP_TEN, KifuNavigationToolbar } from "../components/KifuNavigationToolbar";
import { MobileNavigation } from "../components/MobileNavigation";
import { DISPLAY_SETTINGS_STORAGE_KEY, parseDisplaySettingsRecord } from "../hooks/useBoardPattern";
import { useKifuKeyboardNavigation } from "../hooks/useKifuKeyboardNavigation";
import { useStoredString } from "../hooks/useLocalStorage";
import { PLAY_STACKED_QUERY, useIsLandscapePhone, useMediaQuery } from "../hooks/useMediaQuery";
import { BOARD_CELLS, BOARD_DECORATION_WIDTH, MAX_CELL_SIZE } from "../hooks/useMobileCellSize";
import { useMoveDisplayNotation } from "../hooks/useMoveNotation";
import { DEFAULT_DISPLAY_SETTINGS, type DisplaySettings } from "../types";
import { kifMovesOfLine } from "../utils/lineKifMoves";
import { findTurningPoint } from "../utils/turningPoint";
import {
    engineEvalHistory,
    KifuReading,
    KifuSheetButton,
    KifuStrip,
    moveReading,
} from "./PlayEngineReading";
import { MoveList } from "./PlayMoveList";
import { TurningPointButton } from "./PlayTurningPoint";
import { useStableBoardMaxWidth } from "./useStableBoardMaxWidth";

interface PlayRecordReviewProps {
    record: PlayRecord;
    /** 対局者と結果。スマホでは盤の上の 40px に収まる 2 行にする */
    heading: ReactNode;
    /** 主な操作（続きから指す・研究ノートで開く） */
    actions: ReactNode;
    /** 日時・棋譜のコピー・削除など */
    details: ReactNode;
    /** スマホの操作の行（高さ 44px）に「グラフ」と並べるもの。日時・コピー・削除はシートに入れて、開くボタンを置く */
    mobileActions: { primary: ReactNode; info: ReactNode };
}

/** 棋譜の帯の高さと、手送りとの間。 */
const KIFU_STRIP_PX = 36;

/**
 * スマホの並びで、盤の幅から画面全体に要る高さ（下端の余白は含まない）。上から、アプリの帯 41・対局者と結果 40・
 * 盤と持ち駒・操作の行 44・手送り 40 と、それらの間 4 × 4。盤と持ち駒は、マスの 10.6 倍 + 64px。
 */
const stackedHeight = (boardWidth: number): number =>
    41 + 40 + ((boardWidth - BOARD_DECORATION_WIDTH) / BOARD_CELLS) * 10.6 + 64 + 44 + 40 + 16;

const STACKED_MAX_WIDTH_PX = MAX_CELL_SIZE * BOARD_CELLS + BOARD_DECORATION_WIDTH;

type Line = { path: KifuNode[] } | "loading" | "failed";

const PLACEHOLDER_POSITION = createInitialPositionState();

function useRecordLine(record: PlayRecord): Line {
    const [line, setLine] = useState<Line>("loading");
    useEffect(() => {
        let cancelled = false;
        playRecordTree(record).then(
            (tree) => {
                if (cancelled) return;
                const path = getPathToNode(tree, tree.currentNodeId).flatMap(
                    (id) => tree.nodes.get(id) ?? [],
                );
                setLine({ path });
            },
            (error: unknown) => {
                console.error("端末に残した対局を読み込めませんでした", error);
                if (!cancelled) setLine("failed");
            },
        );
        return () => {
            cancelled = true;
        };
    }, [record]);
    return line;
}

function useStoredDisplaySettings(): DisplaySettings {
    const stored = useStoredString(DISPLAY_SETTINGS_STORAGE_KEY);
    return { ...DEFAULT_DISPLAY_SETTINGS, ...parseDisplaySettingsRecord(stored) };
}

export function PlayRecordReview({
    record,
    heading,
    actions,
    details,
    mobileActions,
}: PlayRecordReviewProps): ReactElement {
    const line = useRecordLine(record);
    const settings = useStoredDisplaySettings();
    const notation = useMoveDisplayNotation();
    const landscapePhone = useIsLandscapePhone();
    const narrow = useMediaQuery(PLAY_STACKED_QUERY);
    const stacked = narrow && !landscapePhone;
    const phone = narrow || landscapePhone;
    // 帯を置く高さの無い画面では、手送りの中央から開く（対局画面の終局後と同じ）。
    const hidesStrip = useMediaQuery("(max-height: 600px)");
    const { maxWidth: boardMaxWidth } = useStableBoardMaxWidth(
        (width) => stackedHeight(width) + (hidesStrip ? 0 : KIFU_STRIP_PX),
    );
    const [graphOpen, setGraphOpen] = useState(false);
    const boardRef = useRef<HTMLDivElement>(null);
    const [flipped, setFlipped] = useState(
        record.sides.gote.role === "human" && record.sides.sente.role !== "human",
    );
    const [selectedPly, setSelectedPly] = useState<number | null>(null);

    const path = typeof line === "string" ? [] : line.path;
    const totalPly = Math.max(0, path.length - 1);
    // 別のタブで対局を続けて待ったをすると、見ている間に手順が短くなる。
    const currentPly = Math.min(selectedPly ?? totalPly, totalPly);
    const goTo = (ply: number) => setSelectedPly(Math.max(0, Math.min(ply, totalPly)));
    const step = {
        onBack: () => goTo(currentPly - 1),
        onForward: () => goTo(currentPly + 1),
        onToStart: () => goTo(0),
        onToEnd: () => goTo(totalPly),
    };
    const navigation = {
        ...step,
        currentPly,
        totalPly,
        onBackTen: () => goTo(currentPly - KIFU_NAV_STEP_TEN),
        onForwardTen: () => goTo(currentPly + KIFU_NAV_STEP_TEN),
    };
    useKifuKeyboardNavigation({
        ...step,
        disabled: path.length === 0,
        containerRef: boardRef,
        // 縦に並べる幅では、文字を大きくするとページを送る操作が要るので、盤の上でもホイールはページに渡す。
        enableWheelNavigation: settings.enableWheelNavigation && !stacked,
    });

    const { sides, startPly, result } = record;
    // 引き継いだ棋譜の手に読みの記録があっても、この対局の AI の読みとしては出さない。
    const kifMoves = kifMovesOfLine(path, notation).map((move) =>
        move.ply > startPly ? move : { ...move, engineSearch: undefined },
    );
    const positionHistory = path.slice(1).map((node) => node.positionAfter);
    const node = path[currentPly];
    const lastMove = settings.highlightLastMove
        ? deriveLastMove(node?.usiMove ?? undefined)
        : undefined;

    const hasEngine = sides.sente.role === "engine" || sides.gote.role === "engine";
    const hasHuman = sides.sente.role === "human" || sides.gote.role === "human";
    const showReading = hasEngine && settings.showEngineReading;
    // 人が続きを指せる対局では、AI の評価値と読み筋を先に見せない（対局画面と同じ）。
    const reveal = result !== null || !hasHuman;
    const evalHistory = engineEvalHistory(kifMoves, startPly);
    const showEval =
        showReading &&
        reveal &&
        evalHistory.some(({ evalCp, evalMate }) => evalCp !== null || evalMate !== null);
    const turningPoint =
        showEval && result ? findTurningPoint(kifMoves, result.winner, startPly) : null;
    const names = playRecordNames(record);

    const board = (
        <div ref={boardRef} className={cn("relative", stacked && "w-full")}>
            <StaticBoardView
                position={node?.positionAfter ?? PLACEHOLDER_POSITION}
                lastMove={lastMove}
                flipBoard={flipped}
                squareNotation={settings.squareNotation}
                moveNotation={notation}
                showBoardLabels={settings.showBoardLabels}
                balanceBottomLabelSpace={false}
                handFrame="outline"
                hideEmptyHandPieces
                {...(stacked
                    ? {
                          fit: { minCellSize: 20, maxCellSize: MAX_CELL_SIZE, viewportInset: 16 },
                          handSize: "auto",
                          reserveHandHeight: true,
                      }
                    : {
                          cellSize: "var(--review-cell-size)",
                          handSize: "medium",
                          handPlacement: "sides",
                      })}
                // 棋譜を読み込むまでは、盤の場所だけを取っておく。
                className={cn(stacked && "w-full", !node && "invisible")}
            />
            {line === "failed" && (
                <p
                    role="alert"
                    className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-wafuu-sumi"
                >
                    {t("match.recordReview.loadError")}
                </p>
            )}
        </div>
    );
    const turningPointRow = turningPoint && (
        <TurningPointButton turningPoint={turningPoint} onSelect={goTo} />
    );
    const graph = showEval && (
        <EvalGraph
            compact
            evalHistory={evalHistory}
            currentPly={currentPly}
            height={phone ? 96 : 72}
            onPlySelect={goTo}
            scrubbable={phone}
            moverLabels={names}
        />
    );
    const kifuReading = (
        <KifuReading
            {...moveReading(kifMoves[currentPly - 1], positionHistory[currentPly - 1])}
            reveal
            shortOnLowWindow={!phone}
            denseOnLowWindow={!phone}
            className="shrink-0"
        />
    );
    const moveList = typeof line !== "string" && (
        <MoveList
            kifMoves={kifMoves.map((move) => ({
                ...move,
                evalCp: move.engineSearch?.scoreCp,
                evalMate: move.engineSearch?.scoreMate,
            }))}
            currentPly={currentPly}
            onPlySelect={goTo}
            showEval={showEval}
            className="min-h-0 flex-1"
        />
    );
    const flipButton = (
        <FlipBoardButton
            flipped={flipped}
            onFlippedChange={setFlipped}
            size={phone ? "md" : "lg"}
        />
    );

    const phoneActions = (
        <div className="flex h-11 shrink-0 items-stretch gap-1">
            {mobileActions.primary}
            {graph && (
                <EvalGraphSheet
                    open={graphOpen}
                    onOpenChange={setGraphOpen}
                    trigger={
                        <MobileReviewActionButton
                            icon={<EvalChartIcon className="h-5 w-5" />}
                            label={t("match.mobileAnalysis.buttonLabel")}
                        />
                    }
                    title={t("match.mobileAnalysis.title")}
                    readingKey={currentPly}
                    graph={graph}
                    navigation={<MobileNavigation {...navigation} />}
                >
                    {turningPointRow}
                    {kifuReading}
                </EvalGraphSheet>
            )}
            {mobileActions.info}
        </div>
    );

    if (landscapePhone) {
        return (
            // 棋譜の再生と同じ並び。盤は画面の高さに合わせ、狭い画面では右の列に 270px を残す。
            <div className="flex min-h-[calc(100svh-41px)] items-stretch justify-center gap-3 pt-1 pb-[max(env(safe-area-inset-bottom),8px)] pl-[max(env(safe-area-inset-left),8px)] pr-[max(env(safe-area-inset-right),8px)] [--review-cell-size:clamp(26px,min(calc((100svh-84px)/9),calc((100vw-385px)/10.6)),52px)]">
                <div className="shrink-0 self-start">{board}</div>
                <div className="flex min-w-0 max-w-md flex-1 flex-col gap-1">
                    <div className="flex h-10 shrink-0 items-center gap-2 px-1">
                        <div className="min-w-0 flex-1">{heading}</div>
                        {flipButton}
                    </div>
                    <div className="flex min-h-14 flex-1 basis-0 flex-col">{moveList}</div>
                    {phoneActions}
                    <MobileNavigation
                        {...navigation}
                        className="flex-nowrap [&>button]:min-w-0 [&>button]:max-w-10 [&>button]:flex-1"
                    />
                </div>
            </div>
        );
    }

    if (stacked) {
        const stripProps = {
            kifMoves,
            positionHistory,
            currentPly,
            onPlySelect: goTo,
            showReading,
            reveal,
        };
        return (
            <div className="flex flex-col gap-1 px-2 pt-1 pb-[max(env(safe-area-inset-bottom),8px)]">
                <div className="flex h-10 items-center gap-2 px-1">
                    <div className="min-w-0 flex-1">{heading}</div>
                    {flipButton}
                </div>
                <div
                    className="mx-auto w-full"
                    style={{
                        maxWidth: Math.min(boardMaxWidth ?? Infinity, STACKED_MAX_WIDTH_PX),
                    }}
                >
                    {board}
                </div>
                {!hidesStrip && <KifuStrip {...stripProps} className="h-8" />}
                {phoneActions}
                <MobileNavigation
                    {...navigation}
                    center={
                        hidesStrip ? (
                            <KifuSheetButton {...stripProps} totalPly={totalPly} />
                        ) : undefined
                    }
                />
            </div>
        );
    }

    const playerRow = (side: Player) => (
        // 長い名前で盤の列を広げない。
        <p className="w-0 flex-1 truncate text-sm font-semibold text-wafuu-sumi">
            {side === "sente" ? "☗" : "☖"} {names[side]}
        </p>
    );
    return (
        // 盤の列の幅はマスの 10.6 倍 + 87px。右の欄は列の間 56px・左右の余白 32px・縦のスクロールバー 15px と
        // 合わせて引く。縦は、画面の見出し・対局者の 2 行・手送りと余白の分を引く。
        <div className="flex justify-center gap-14 px-4 py-3 [--panel-width:400px] [--review-cell-size:clamp(34px,min(calc((100dvh-216px)/9),calc((100vw-590px)/10.6)),72px)] min-[1700px]:[--panel-width:460px] min-[1700px]:[--review-cell-size:clamp(34px,min(calc((100dvh-216px)/9),calc((100vw-650px)/10.6)),72px)]">
            <div className="flex shrink-0 flex-col gap-2">
                <div className="flex h-9 items-center justify-between gap-2">
                    {playerRow(flipped ? "sente" : "gote")}
                    {flipButton}
                </div>
                {board}
                <div className="flex h-6 items-center">{playerRow(flipped ? "gote" : "sente")}</div>
                <KifuNavigationToolbar {...navigation} size="large" />
            </div>
            <div className="w-[var(--panel-width)] shrink-0">
                {/* 高さは盤の列に合わせ、手数の多い棋譜は一覧の中だけを送る。 */}
                <div
                    className={cn(
                        "flex h-0 flex-col gap-4 [@media(max-height:700px)]:gap-3",
                        showEval
                            ? "min-h-[max(100%,min(640px,calc(100dvh-65px)))]"
                            : "min-h-[max(100%,min(480px,calc(100dvh-65px)))]",
                    )}
                >
                    {heading}
                    {actions}
                    <section
                        aria-label={t("match.playLayout.recordLabel")}
                        className={cn(
                            cardVariants({ variant: "washi" }),
                            "flex min-h-0 flex-1 flex-col gap-2 p-4 [@media(max-height:700px)]:gap-1.5 [@media(max-height:700px)]:p-3",
                        )}
                    >
                        <h2 className={SECTION_TITLE_CLASS}>{t("match.playLayout.recordLabel")}</h2>
                        {showEval && kifuReading}
                        {graph}
                        {turningPointRow}
                        {moveList}
                    </section>
                    {details}
                </div>
            </div>
        </div>
    );
}
