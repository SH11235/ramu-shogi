/**
 * PVプレビューダイアログ
 *
 * 読み筋（PV）を独立した将棋盤で再生できるモーダル
 */

import type { PositionState, Square } from "@shogi/app-core";
import { applyMoveAllowingStudyPass } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CloseIconButton } from "../../close-icon-button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../dialog";
import { StaticBoardView } from "../../static-board-view";
import { useIsLandscapePhone } from "../hooks/useMediaQuery";
import type { MoveDisplayNotation } from "../moveDisplayNotation";
import type { SquareNotation } from "../types";
import type { PvDisplayMove } from "../utils/kifFormat";
import { convertPvToDisplay, formatEval } from "../utils/kifFormat";
import { isPlainKifuInput } from "../utils/kifuNavigation";

interface PvPreviewDialogProps {
    /** 閉じるコールバック */
    onClose: () => void;
    onCloseAutoFocus?: (event: Event) => void;
    /** PV（USI形式の指し手配列） */
    pv: string[];
    /** 開始局面 */
    startPosition: PositionState;
    /** 手数（何手目のPVか） */
    ply: number;
    /** 評価値（センチポーン） */
    evalCp?: number;
    /** 通常探索の mate スコア */
    evalMate?: number;
    /** マス内座標表示形式 */
    squareNotation?: SquareNotation;
    /** 読み筋と段のラベルの書き方（開いた画面の表記に揃える） */
    moveNotation?: MoveDisplayNotation;
    /** 盤外ラベル表示 */
    showBoardLabels?: boolean;
    /** 後手を手前にする（開いた画面の盤の向きに合わせる） */
    flipBoard?: boolean;
    /** 読み上げ用の説明（画面には出さない）。渡したときだけ付け、ダイアログに関連付ける。 */
    description?: string;
    /**
     * 読み筋の最初の手の表記の差し替え（直前の手と同じマスへの手を「同」と書く、など、
     * 開いた画面の表記に揃えるため）。省略時は、これまでどおりの表記。
     */
    firstMoveLabel?: string;
}

/** PC の広いダイアログでも、盤をこれ以上大きくしない（読み筋の一覧まで 1 画面に収める）。 */
const MAX_PREVIEW_CELL_SIZE = 40;
/**
 * マスの下限。盤面の本体（28px）より小さくまで許す。ダイアログは余白の分だけ盤に使える幅が狭く、
 * 320px 幅の端末では 28px だと盤がはみ出す。
 */
const MIN_PREVIEW_CELL_SIZE = 22;
/** 画面の幅のうち、盤に使えない分。ダイアログの外側の余白 24 + 枠 2 + 内側の余白 24（スマホ）。 */
const DIALOG_CHROME_WIDTH = 50;
/**
 * 盤のほかに縦に要る高さ（題・持ち駒 2 段・送りのボタン・読み筋の 1 行・余白）と、ダイアログの外の余白。
 * 背の低いスマホ（375x553 など）では、幅でなく高さで盤の大きさが決まる。
 */
const DIALOG_CHROME_HEIGHT = 270;
const DIALOG_OUTER_MARGIN = 24;
/** 盤の高さはマスの約 10.4 倍（9 マスと筋・段の見出し・枠）。 */
const BOARD_HEIGHT_PER_CELL = 10.4;
/** 横に倒したスマホで、左に置く盤（左右の駒台を含む）の幅と高さは、マスの 10.6 倍 + 75px と 9 倍 + 24px。 */
const SIDE_BOARD_CHROME_WIDTH = 75;
const SIDE_BOARD_WIDTH_PER_CELL = 10.6;
const SIDE_BOARD_CHROME_HEIGHT = 24;
/** 盤の右に残す幅（送りのボタン 4 つと手数が 1 行に入る幅）と、盤との間。 */
const SIDE_COLUMN_WIDTH = 240;
const SIDE_COLUMN_GAP = 12;

/** 横に倒したスマホで、題・ボタン・読み筋を右に残して、盤を高さいっぱいに置けるマスの大きさ。 */
const landscapeCellSize = (width: number, height: number): number =>
    Math.max(
        MIN_PREVIEW_CELL_SIZE,
        Math.min(
            MAX_PREVIEW_CELL_SIZE,
            Math.floor((height - DIALOG_CHROME_WIDTH - SIDE_BOARD_CHROME_HEIGHT) / 9),
            Math.floor(
                (width -
                    DIALOG_CHROME_WIDTH -
                    SIDE_COLUMN_GAP -
                    SIDE_COLUMN_WIDTH -
                    SIDE_BOARD_CHROME_WIDTH) /
                    SIDE_BOARD_WIDTH_PER_CELL,
            ),
        ),
    );

const NAV_BUTTON_CLASS =
    "min-w-10 px-3 py-2.5 text-sm bg-muted hover:bg-muted/80 rounded border border-border aria-disabled:opacity-50 aria-disabled:cursor-not-allowed cursor-pointer";

/** 続きのある側の端を薄くする。 */
const fadeMask = (
    { start, end }: { start: boolean; end: boolean },
    vertical: boolean,
): string | false => {
    if (start && end) {
        return vertical
            ? "[mask-image:linear-gradient(to_bottom,transparent,#000_24px,#000_calc(100%-24px),transparent)]"
            : "[mask-image:linear-gradient(to_right,transparent,#000_24px,#000_calc(100%-24px),transparent)]";
    }
    if (end) {
        return vertical
            ? "[mask-image:linear-gradient(to_bottom,#000_calc(100%-24px),transparent)]"
            : "[mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)]";
    }
    if (!start) return false;
    return vertical
        ? "[mask-image:linear-gradient(to_top,#000_calc(100%-24px),transparent)]"
        : "[mask-image:linear-gradient(to_left,#000_calc(100%-24px),transparent)]";
};

export function PvPreviewDialog({
    onClose,
    onCloseAutoFocus,
    pv,
    startPosition,
    ply,
    evalCp,
    evalMate,
    squareNotation = "none",
    moveNotation = "japanese",
    showBoardLabels = false,
    flipBoard = false,
    description,
    firstMoveLabel,
}: PvPreviewDialogProps): ReactElement {
    const landscape = useIsLandscapePhone();
    const [viewport, setViewport] = useState(() =>
        typeof window === "undefined"
            ? { width: 0, height: 0 }
            : { width: window.innerWidth, height: window.innerHeight },
    );
    useEffect(() => {
        const update = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
        window.addEventListener("resize", update);
        return () => window.removeEventListener("resize", update);
    }, []);
    const cellSizeForHeight = Math.floor(
        (viewport.height - DIALOG_OUTER_MARGIN - DIALOG_CHROME_HEIGHT) / BOARD_HEIGHT_PER_CELL,
    );
    // 盤のマスの大きさは、ダイアログの中身の幅に合わせる。ダイアログは body 直下へ出るので、
    // 開いた画面の `--shogi-cell-size` は届かない。背の低い画面では高さからも抑える。
    const boardFit = {
        minCellSize: MIN_PREVIEW_CELL_SIZE,
        maxCellSize: Math.min(MAX_PREVIEW_CELL_SIZE, cellSizeForHeight),
        viewportInset: DIALOG_CHROME_WIDTH,
    };

    // 現在のプレビュー位置（0 = 開始局面、1 = PVの1手目後、...）
    const [previewIndex, setPreviewIndex] = useState(0);
    const opener = useRef<HTMLElement | null>(null);
    const [pvList, setPvList] = useState<HTMLDivElement | null>(null);
    useEffect(() => {
        if (!pvList) return;
        // 開始局面には読み筋の手がないので、選択を探さず先頭に戻す。
        const current =
            previewIndex === 0 ? null : pvList.querySelector<HTMLElement>('[aria-current="true"]');
        if (current) current.scrollIntoView({ block: "nearest", inline: "nearest" });
        else {
            pvList.scrollLeft = 0;
            pvList.scrollTop = 0;
        }
    }, [pvList, previewIndex]);

    /** 読み筋の列に、まだ見えていない手が残っている側。 */
    const [fades, setFades] = useState({ start: false, end: false });
    const updateFades = (): void => {
        if (!pvList) return;
        const start = pvList.scrollLeft > 1 || pvList.scrollTop > 1;
        const end =
            pvList.scrollLeft + pvList.clientWidth < pvList.scrollWidth - 1 ||
            pvList.scrollTop + pvList.clientHeight < pvList.scrollHeight - 1;
        setFades((shown) => (shown.start === start && shown.end === end ? shown : { start, end }));
    };
    const onListResize = useEffectEvent(updateFades);
    useEffect(() => {
        if (!pvList) return;
        const observer = new ResizeObserver(() => onListResize());
        observer.observe(pvList);
        return () => observer.disconnect();
    }, [pvList]);

    // 各ステップの局面を事前計算（有効な手のみ）
    const { positions, validPv } = (() => {
        const positionResult: PositionState[] = [startPosition];
        const validMoves: string[] = [];
        let currentPosition = startPosition;

        for (const move of pv) {
            const moveResult = applyMoveAllowingStudyPass(currentPosition, move, {
                validateTurn: false,
            });
            if (!moveResult.ok) {
                // 無効な手以降は無視（エンジンPVの既知の動作）
                break;
            }
            validMoves.push(move);
            positionResult.push(moveResult.next);
            currentPosition = moveResult.next;
        }

        return { positions: positionResult, validPv: validMoves };
    })();

    // 有効なPVを表示用に変換
    const pvDisplay: PvDisplayMove[] = convertPvToDisplay(validPv, startPosition, moveNotation).map(
        (move, index) =>
            index === 0 && firstMoveLabel !== undefined
                ? { ...move, displayText: firstMoveLabel }
                : move,
    );

    // 最終手情報
    const lastMove = (() => {
        if (previewIndex === 0) return undefined;
        const move = validPv[previewIndex - 1];
        // パスには移動元も移動先も無い（`pass` は 4 文字なので、移動として読まないよう先に見る）。
        if (!move || move.toLowerCase() === "pass") return undefined;

        // 打ち駒の場合
        if (move.includes("*")) {
            const to = move.slice(-2) as Square;
            return { from: undefined, to };
        }

        // 移動の場合
        const from = move.slice(0, 2) as Square;
        const to = move.slice(2, 4) as Square;
        return { from, to };
    })();

    // 現在の局面
    const currentPosition = positions[previewIndex] ?? startPosition;

    // キーボード操作
    const handleKeyDown = useEffectEvent((e: KeyboardEvent) => {
        if (!isPlainKifuInput(e)) return;
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            e.preventDefault();
            setPreviewIndex((prev) => Math.max(0, prev - 1));
        } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            e.preventDefault();
            setPreviewIndex((prev) => Math.min(positions.length - 1, prev + 1));
        } else if (e.key === "Home") {
            e.preventDefault();
            setPreviewIndex(0);
        } else if (e.key === "End") {
            e.preventDefault();
            setPreviewIndex(positions.length - 1);
        } else if (e.key === "Escape") {
            e.preventDefault();
            onClose();
        }
    });

    // キーボードイベントをリッスン（マウント中は常にアクティブ）
    useEffect(() => {
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    // positions.length が変わったときに previewIndex が範囲外にならないようクランプ
    // （開いたままPVが差し替わった場合への対応）
    useEffect(() => {
        if (positions.length > 0) {
            setPreviewIndex((prev) => Math.min(prev, positions.length - 1));
        }
        onListResize();
    }, [positions.length]);

    const evalText = formatEval(evalCp, evalMate);

    return (
        <Dialog defaultOpen onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent
                onOpenAutoFocus={() => {
                    opener.current =
                        document.activeElement instanceof HTMLElement
                            ? document.activeElement
                            : null;
                }}
                onCloseAutoFocus={
                    onCloseAutoFocus ??
                    ((event) => {
                        if (opener.current?.isConnected) {
                            event.preventDefault();
                            opener.current.focus();
                        }
                    })
                }
                // 盤と送りのボタン・読み筋を 1 画面に収めるため、背の低い画面でも高さをほぼ使う。
                className={cn(
                    "max-h-[calc(100dvh-24px)] p-3",
                    // 横に倒した画面は高さが無いので、盤を左、題・ボタン・読み筋を右に置く。
                    landscape
                        ? "grid max-w-[860px] grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-x-3 gap-y-2"
                        : "max-w-[500px] sm:p-6",
                )}
                // 説明を渡したときだけ関連付ける（渡さない呼び出しは、これまでどおり）。
                hasDescription={description !== undefined}
            >
                <DialogHeader
                    className={cn(
                        "flex min-h-8 flex-row items-center justify-between pr-8",
                        landscape && "col-start-2 row-start-1 text-left",
                    )}
                >
                    <DialogTitle className="text-sm font-medium">
                        {ply === 0
                            ? t("match.pvPreview.initialPositionTitle")
                            : t("match.pvPreview.afterMoveTitle", { ply })}
                        {evalText && (
                            <span className="ml-2 whitespace-nowrap text-xs font-normal text-wafuu-sumi-light">
                                [{evalText}]
                            </span>
                        )}
                    </DialogTitle>
                    {description !== undefined && (
                        <DialogDescription className="sr-only">{description}</DialogDescription>
                    )}
                </DialogHeader>
                {/* 右上の閉じるボタン */}
                <CloseIconButton onClick={onClose} className="absolute right-3 top-3" />

                <div className={landscape ? "contents" : "flex flex-col gap-1.5"}>
                    {/* 持っていない駒は盤面の画面と同じく出さない。持ち駒が無い段も同じ高さを取り、
                        手を送るたびに盤が上下に動かないようにする。 */}
                    <StaticBoardView
                        position={currentPosition}
                        flipBoard={flipBoard}
                        lastMove={lastMove}
                        squareNotation={squareNotation}
                        moveNotation={moveNotation}
                        showBoardLabels={showBoardLabels}
                        handSize="auto"
                        hideEmptyHandPieces
                        reserveHandHeight
                        fit={boardFit}
                        cellSize={
                            landscape
                                ? landscapeCellSize(viewport.width, viewport.height)
                                : undefined
                        }
                        handPlacement={landscape ? "sides" : "rows"}
                        balanceBottomLabelSpace={!landscape}
                        className={
                            landscape
                                ? "col-start-1 row-span-2 row-start-1"
                                : "w-full items-center gap-1"
                        }
                    />

                    <div
                        className={
                            landscape
                                ? // 手の数で箱が伸びないよう、高さは左の盤だけで決める。
                                  "col-start-2 row-start-2 flex h-0 min-h-full min-w-0 flex-col gap-2"
                                : "contents"
                        }
                    >
                        {/* ナビゲーション: 手数表示とボタンを1行に */}
                        <div
                            className={cn(
                                "flex shrink-0 items-center gap-1.5",
                                landscape ? "flex-wrap justify-start" : "justify-center",
                            )}
                        >
                            <button
                                type="button"
                                onClick={() => setPreviewIndex(0)}
                                aria-label={t("match.pvPreview.firstButton")}
                                title={t("match.pvPreview.firstButton")}
                                aria-disabled={previewIndex === 0}
                                tabIndex={previewIndex === 0 ? -1 : undefined}
                                className={NAV_BUTTON_CLASS}
                            >
                                |&lt;
                            </button>
                            <button
                                type="button"
                                onClick={() => setPreviewIndex((prev) => Math.max(0, prev - 1))}
                                aria-label={t("match.pvPreview.previousButton")}
                                title={t("match.pvPreview.previousButton")}
                                aria-disabled={previewIndex === 0}
                                tabIndex={previewIndex === 0 ? -1 : undefined}
                                className={NAV_BUTTON_CLASS}
                            >
                                &lt;
                            </button>
                            <span
                                className={cn(
                                    "text-center text-xs text-wafuu-sumi-light",
                                    landscape ? "min-w-10" : "min-w-[80px]",
                                )}
                            >
                                {t("match.pvPreview.previewProgress", {
                                    current: previewIndex,
                                    count: validPv.length,
                                })}
                            </span>
                            <button
                                type="button"
                                onClick={() =>
                                    setPreviewIndex((prev) =>
                                        Math.min(positions.length - 1, prev + 1),
                                    )
                                }
                                aria-label={t("match.pvPreview.nextButton")}
                                title={t("match.pvPreview.nextButton")}
                                aria-disabled={previewIndex >= positions.length - 1}
                                tabIndex={previewIndex >= positions.length - 1 ? -1 : undefined}
                                className={NAV_BUTTON_CLASS}
                            >
                                &gt;
                            </button>
                            <button
                                type="button"
                                onClick={() => setPreviewIndex(positions.length - 1)}
                                aria-label={t("match.pvPreview.lastButton")}
                                title={t("match.pvPreview.lastButton")}
                                aria-disabled={previewIndex >= positions.length - 1}
                                tabIndex={previewIndex >= positions.length - 1 ? -1 : undefined}
                                className={NAV_BUTTON_CLASS}
                            >
                                &gt;|
                            </button>
                        </div>

                        {/* 読み筋リスト。長い読み筋でも縦を取らないよう 1 行にし、見ている手を見える位置へ送る。
                        スクロール欄の縁や送った先で焦点の印が切れないよう、配置を変えずに内側と送りの位置に印の幅だけ余白を取る
                        (選択中の地は濃く、内側に描く印は見分けにくい)。 */}
                        <div
                            ref={setPvList}
                            onScroll={updateFades}
                            className={cn(
                                "-m-1 flex gap-0.5 p-1 overscroll-contain whitespace-nowrap scrollbar-hide text-xs font-mono tabular-nums [scrollbar-width:none] [-ms-overflow-style:none]",
                                landscape
                                    ? "min-h-0 flex-1 scroll-py-6 flex-wrap content-start overflow-y-auto"
                                    : "scroll-px-6 overflow-x-auto",
                                // 送りの棒を出さないので、続きのある側の端を薄くして示す。
                                fadeMask(fades, landscape),
                            )}
                        >
                            {pvDisplay.map((move, index) => {
                                const moveNumber = index + 1;
                                return (
                                    <button
                                        key={`${moveNumber}:${move.usiMove}`}
                                        type="button"
                                        aria-current={
                                            moveNumber === previewIndex ? "true" : undefined
                                        }
                                        onClick={() => setPreviewIndex(moveNumber)}
                                        className={`h-10 shrink-0 px-1.5 rounded cursor-pointer ${
                                            index + 1 === previewIndex
                                                ? "bg-accent"
                                                : "hover:bg-muted"
                                        } ${
                                            move.turn === "sente"
                                                ? "text-wafuu-shu"
                                                : "text-wafuu-ai"
                                        }`}
                                    >
                                        {move.displayText}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
