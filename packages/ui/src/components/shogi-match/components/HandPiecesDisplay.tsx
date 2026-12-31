import type { PieceType, Player, PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { readyForTouchDrag } from "../dnd/readyForTouchDrag";
import { getPieceImagePath, PIECE_LABELS } from "../utils/constants";
import { HandPieceAdjuster } from "./HandPieceAdjuster";
import { PlayerIcon } from "./PlayerIcon";

const HAND_ORDER: PieceType[] = ["R", "B", "G", "S", "N", "L", "P"];

/** サイズ設定: compact=小さい盤, medium=モバイルと対局画面, normal=PC用 */
type HandPieceSize = "compact" | "medium" | "normal";

/**
 * 個数の文字は盤のマスに合わせる。下限は 9px（スマホの盤の横の駒台では駒が 20px 前後になり、
 * それより大きい札は駒を隠してしまう）。
 */
const CELL_BADGE_SIZE = "text-[max(9px,calc(var(--shogi-cell-size,48px)*0.26))]";

const SIZE_CONFIG = {
    compact: {
        imageSize: "h-6 w-6",
        badgeSize: "text-[11px]",
        badgePos: "-top-0.5 -right-0.5",
        badgePosUpsideDown: "-right-0.5 -bottom-0.5",
    },
    medium: {
        // 盤のマスに合わせる（マスが大きい画面で、持ち駒だけ小さく見えないように）。
        imageSize:
            "h-[calc(var(--shogi-cell-size,48px)*0.8)] w-[calc(var(--shogi-cell-size,48px)*0.8)]",
        badgeSize: CELL_BADGE_SIZE,
        badgePos: "-top-1 -right-1.5",
        badgePosUpsideDown: "-right-1.5 -bottom-1",
    },
    normal: {
        imageSize: "h-10 w-10",
        badgeSize: "text-[13px]",
        badgePos: "-top-1 -right-1",
        badgePosUpsideDown: "-right-1 -bottom-1",
    },
} as const;

/** 盤上の駒と同じスタイルの駒表示 */
function PieceToken({
    pieceType,
    owner,
    count,
    flipBoard = false,
    size = "normal",
    showCount = true,
    inlineCount = false,
}: {
    pieceType: PieceType;
    owner: Player;
    count: number;
    flipBoard?: boolean;
    size?: HandPieceSize;
    /** 個数の札を出すか（1 枚・0 枚を出すかは呼び出し側が決める） */
    showCount?: boolean;
    /**
     * 個数を駒に重ねる札ではなく、駒の右に小さな数字で添える。小さい駒（スマホの盤の上下の段）では
     * 札が駒と同じくらいの大きさになり、駒を隠してしまうため。
     */
    inlineCount?: boolean;
}): ReactElement {
    // 盤面と同じ規則: 反転時は先手が逆さ、通常時は後手が逆さ
    const upsideDown = flipBoard ? owner === "sente" : owner === "gote";
    const config = SIZE_CONFIG[size];
    const imagePath = getPieceImagePath(owner, pieceType, false, upsideDown);

    if (inlineCount) {
        return (
            // 行の中で先手・後手の印と高さをそろえるため、inline にしない（inline だと行の下に余白が
            // できて、駒だけが上にずれる）。
            <span className="flex items-end">
                <img
                    src={imagePath}
                    alt={t("match.handPieces.ownedPieceLabel", {
                        side: t(owner === "sente" ? "common.senteLabel" : "common.goteLabel"),
                        piece: PIECE_LABELS[pieceType],
                    })}
                    className={cn(config.imageSize, "object-contain drop-shadow-piece")}
                    draggable={false}
                />
                {showCount && (
                    <span
                        // 個数は駒ボタンの名前で読み上げる（数字は見た目だけ）。
                        aria-hidden="true"
                        className="text-[max(10px,calc(var(--shogi-cell-size,48px)*0.3))] font-bold leading-none tabular-nums text-wafuu-sumi"
                    >
                        {count}
                    </span>
                )}
            </span>
        );
    }

    return (
        <span className="relative inline-flex items-center justify-center">
            <img
                src={imagePath}
                alt={t("match.handPieces.ownedPieceLabel", {
                    side: t(owner === "sente" ? "common.senteLabel" : "common.goteLabel"),
                    piece: PIECE_LABELS[pieceType],
                })}
                className={cn(config.imageSize, "object-contain drop-shadow-piece")}
                draggable={false}
            />
            {/* 個数は読める大きさの丸い札にして、駒の先（細い側）の脇に置く。駒は先が細い五角形なので、
                広い側に置くと駒の体に重なる。正立の駒は右上、逆さの駒は見た目で右下。 */}
            {showCount && (
                <span
                    // 個数は駒ボタンの名前で読み上げる（札は見た目だけ）。
                    aria-hidden="true"
                    className={cn(
                        "absolute flex h-[1.4em] min-w-[1.4em] items-center justify-center rounded-full px-[0.3em] font-bold tabular-nums shadow-sm ring-1 ring-background",
                        config.badgeSize,
                        // 文字の大きさの後に置く（前に置くと cn が文字の大きさとの衝突として消す）。
                        "leading-none",
                        upsideDown ? config.badgePosUpsideDown : config.badgePos,
                        count > 0
                            ? "bg-wafuu-sumi text-background"
                            : "bg-muted text-muted-foreground",
                    )}
                >
                    {count}
                </span>
            )}
        </span>
    );
}

export type HandFrame = "muted" | "outline";

/**
 * `reserveHeight` で取る 1 段分の高さ。駒がある段の枠（駒・駒の枠・欄の余白と線）より少し高い。
 * compact でも 34px（24px の駒に余白と線）は要る。
 */
const RESERVED_ROW_HEIGHT: Record<HandFrame, string> = {
    muted: "min-h-[max(34px,calc(var(--shogi-cell-size,48px)*0.8+15px))]",
    outline: "min-h-[calc(var(--shogi-cell-size,48px)*0.8+16px)]",
};

/**
 * 駒のある段 (medium の駒 0.8c と駒の枠・段の線で 10px) とちょうど同じ高さ。縦を詰めたい画面で使う。
 * 手を送って持ち駒が増減しても、段の高さは変わらない。
 */
const FIT_RESERVED_ROW_HEIGHT = "min-h-[calc(var(--shogi-cell-size,48px)*0.8+10px)]";

// コンテナ用のサイズ設定
const CONTAINER_SIZE_CONFIG = {
    compact: {
        piecesContainer: "flex-nowrap gap-0",
        marker: "text-sm w-4",
        buttonPadding: "p-0.5",
        rowMinHeight: "min-h-[28px]",
    },
    medium: {
        piecesContainer: "flex-nowrap gap-0.5",
        marker: "text-base w-5",
        buttonPadding: "p-0.5",
        // 駒のある段（駒 0.8c と駒の枠・段の線で 10px）と同じ高さにし、空の段で枠が低くならないようにする。
        rowMinHeight: "min-h-[max(34px,calc(var(--shogi-cell-size,48px)*0.8+10px))]",
    },
    normal: {
        piecesContainer: "flex-wrap gap-0.5",
        marker: "text-xl w-7",
        buttonPadding: "p-0.5",
        rowMinHeight: "",
    },
} as const;

interface HandPiecesDisplayProps {
    /** 持ち駒を持つプレイヤー */
    owner: Player;
    /** 持ち駒の状態 */
    hand: PositionState["hands"][Player];
    /** 選択中の持ち駒 */
    selectedPiece?: PieceType | null;
    /** 駒を選べるかどうか（省くと見るだけ） */
    isActive?: boolean;
    /** 持ち駒クリック時のコールバック */
    onHandSelect?: (piece: PieceType) => void;
    /** 駒を掴んで動かせる間だけ渡す */
    onPiecePointerDown?: (owner: Player, pieceType: PieceType, e: React.PointerEvent) => void;
    /** 編集モードかどうか */
    isEditMode?: boolean;
    /** 対局中かどうか（対局中のみ持ち駒がない駒を非表示にする） */
    isMatchRunning?: boolean;
    /** 0枚の駒を非表示にするか（編集モード時は常に表示） */
    hideEmptyPieces?: boolean;
    /** 持ち駒を増やす（編集モード用。`onDecrement` と揃うと、駒を押して枚数を変えられる） */
    onIncrement?: (piece: PieceType) => void;
    /** 持ち駒を減らす（編集モード用） */
    onDecrement?: (piece: PieceType) => void;
    /** 駒箱に残っている枚数（編集モード用） */
    getBoxRemaining?: (piece: PieceType) => number;
    /** 盤面反転状態 */
    flipBoard?: boolean;
    /** サイズ: compact=小さい盤, medium=モバイルと対局画面, normal=PC用 */
    size?: HandPieceSize;
    /** AIプレイヤーかどうか */
    isAI?: boolean;
    /** 駒を縦に並べる（盤の横に置く駒台）。compact 系のサイズで使う */
    vertical?: boolean;
    /** 縦の駒台で、駒を上（start）と下（end）のどちらに寄せるか。`vertical` のときだけ効く */
    verticalAlign?: "start" | "end";
    /**
     * 縦の駒台の駒の間を、下にラベルの余白が無い盤（マス 9 個と 24px）の高さに 7 種類が収まるまで詰める。
     * マスが 30px 以上なら詰めない。
     */
    fitsBoardHeight?: boolean;
    /**
     * `reserveHeight` で空の段に取る高さの基準（"muted" は 34px を下限にする）。見た目はどちらも同じで、
     * 駒台は面も枠も持たず、地に直接置く。
     */
    frame?: HandFrame;
    /**
     * 横長の段で、持ち駒が無くても 1 段分の高さを取る（駒を取った・打ったときに盤が上下に動かないように）。
     * 縦の駒台は盤の高さに合わせるので効かない。
     */
    reserveHeight?: boolean | "compact" | "fit";
    /**
     * 横長の段で、持ち駒が無くても先後の印を出す（対局者の帯が無い画面で、どちらの駒台かを示す）。
     * `reserveHeight` で高さを取る段は、この指定が無くても印を出す。
     */
    markEmptyRow?: boolean;
}

export function HandPiecesDisplay({
    owner,
    hand,
    selectedPiece = null,
    isActive = false,
    onHandSelect,
    onPiecePointerDown,
    isEditMode = false,
    isMatchRunning = false,
    hideEmptyPieces,
    onIncrement,
    onDecrement,
    getBoxRemaining,
    flipBoard = false,
    size = "normal",
    isAI = false,
    vertical = false,
    verticalAlign = "start",
    fitsBoardHeight = false,
    frame = "muted",
    reserveHeight = false,
    markEmptyRow = false,
}: HandPiecesDisplayProps): ReactElement | null {
    const containerConfig = CONTAINER_SIZE_CONFIG[size];
    const isCompactLayout = vertical || size === "compact" || size === "medium";
    // 横長の段で枚数を直す（スマホ）ときは、7 種を段の幅いっぱいに広げて、押す範囲を広く取る。
    const spreadsPieces = isEditMode && !vertical && isCompactLayout;
    // 縦の駒台は、マスに合わせた大きさ（medium）で描く。normal の横並び用の幅確保は縦では使えない。
    const tokenSize = vertical && size === "normal" ? "medium" : size;
    // スマホの盤の上下の段（横並びの小さい駒）では、個数を駒の右に添える（札を重ねると駒が隠れる）。
    // 局面編集では 0 と 1 も見分けるので、駒の脇の札のまま。
    const inlineCount =
        !vertical && !isEditMode && (tokenSize === "medium" || tokenSize === "compact");
    // PlayerIcon用のサイズマッピング。盤の横の縦の駒台は幅に余裕があるので、先後の印をはっきり見せる。
    const iconSize = vertical ? "lg" : size === "compact" ? "xs" : size === "medium" ? "sm" : "lg";
    const shouldHideEmptyPieces = hideEmptyPieces ?? (isMatchRunning && !isEditMode);
    const allPiecesEmpty = HAND_ORDER.every((p) => (hand[p] ?? 0) === 0);

    // compact/medium レイアウトでは全駒0なら行ごと非表示（モバイルはスペースが限られるため）
    // 縦の駒台は盤の横の場所を固定で取るので、空でも外さない。
    const isRowHidden =
        shouldHideEmptyPieces && allPiecesEmpty && isCompactLayout && !vertical && !markEmptyRow;
    const reservesHeight = reserveHeight && !vertical;
    const reservedRowHeight =
        reserveHeight === "compact"
            ? "min-h-[34px]"
            : reserveHeight === "fit"
              ? FIT_RESERVED_ROW_HEIGHT
              : RESERVED_ROW_HEIGHT[frame];
    if (isRowHidden && !reservesHeight) {
        return null;
    }
    if (isRowHidden) {
        return (
            // 持ち駒が無くても先後の印は残し、どちらの駒台かを示す。
            <div
                className={cn(
                    "flex w-full items-center border border-transparent px-1",
                    reservedRowHeight,
                )}
            >
                <PlayerIcon
                    side={owner}
                    isAI={isAI}
                    size={iconSize}
                    className="shrink-0"
                    enableZoom={isAI}
                />
            </div>
        );
    }

    const content = (
        <div
            ref={onPiecePointerDown ? readyForTouchDrag : undefined}
            className={cn(
                // 駒台は面も枠も持たない（盤だけが色を持つ）。透明の線は、駒のある段と空の段の高さを揃えるため。
                "border border-transparent",
                vertical
                    ? cn(
                          "flex h-full w-full items-center px-0.5 py-1",
                          fitsBoardHeight
                              ? "gap-[clamp(0px,calc((var(--shogi-cell-size,48px)*3.4-74px)/7),4px)]"
                              : "gap-1",
                          // 先後の印は駒台の端（持ち主の側）に固定し、駒はその隣から積む（駒が増えても
                          // 印が動かないように）。下の駒台は印を一番下に置き、駒は上へ積む。
                          verticalAlign === "end"
                              ? "flex-col-reverse justify-start"
                              : "flex-col justify-start",
                      )
                    : cn(
                          "flex items-center justify-start w-full px-1",
                          reserveHeight === "fit"
                              ? FIT_RESERVED_ROW_HEIGHT
                              : containerConfig.rowMinHeight,
                      ),
            )}
        >
            {/* 先手/後手マーカー - 固定幅で左端に配置 */}
            <PlayerIcon
                side={owner}
                isAI={isAI}
                size={iconSize}
                className="shrink-0"
                enableZoom={isAI}
            />
            {/* 持ち駒コンテナ - 駒だけが詰まる */}
            <div
                className={cn(
                    "relative flex",
                    vertical
                        ? "flex-col items-start gap-1"
                        : cn(
                              "items-center",
                              containerConfig.piecesContainer,
                              spreadsPieces && "min-w-0 flex-1 gap-0",
                          ),
                )}
            >
                {/* 横幅/高さ確保用のダミー要素 */}
                {!isCompactLayout ? (
                    // PC版: 全7種の駒の横幅を確保
                    <div className="invisible flex items-center gap-0.5" aria-hidden="true">
                        {HAND_ORDER.map((piece) => (
                            <div key={piece} className="flex items-center gap-px">
                                <div
                                    className={cn(
                                        "border-2 border-transparent rounded-lg",
                                        containerConfig.buttonPadding,
                                    )}
                                >
                                    <PieceToken
                                        pieceType={piece}
                                        owner={owner}
                                        count={0}
                                        flipBoard={flipBoard}
                                        size={size}
                                    />
                                </div>
                                <div className="h-8 w-5" />
                            </div>
                        ))}
                    </div>
                ) : null}

                {/* 実際の駒（PC版は absolute で左寄せ、モバイル版は通常フロー） */}
                <div
                    data-testid="hand-pieces-actual"
                    className={
                        !isCompactLayout
                            ? "absolute left-0 top-0 flex items-center gap-0.5 h-full"
                            : "contents"
                    }
                >
                    {HAND_ORDER.map((piece) => {
                        const count = hand[piece] ?? 0;

                        // 選択の枠は、選べる側（手番側）の駒台にだけ出す。両方の駒台に同じ
                        // 選択を渡されても、相手の駒台の同じ種類の駒は光らせない。
                        const selected = isActive && selectedPiece === piece;
                        // 編集モード時は0個でもドラッグ可能（ストックとして機能）
                        const canDrag = (count > 0 || isEditMode) && Boolean(onPiecePointerDown);
                        const canSelect = count > 0 && isActive;
                        const isDisabled = !canDrag && !canSelect && !isEditMode;

                        // 対局中は持っている駒だけ詰めて表示
                        // 対局前（!isMatchRunning）は編集のために全ての駒を表示する
                        if (shouldHideEmptyPieces && count === 0) {
                            return null;
                        }

                        const countLabel = t("match.handPieces.pieceCountLabel", {
                            side: t(owner === "sente" ? "common.senteLabel" : "common.goteLabel"),
                            piece: PIECE_LABELS[piece],
                            count,
                        });
                        const pieceButton = (
                            <button
                                key={`${owner}-${piece}`}
                                type="button"
                                aria-label={countLabel}
                                aria-pressed={
                                    canSelect && !isEditMode && onHandSelect ? selected : undefined
                                }
                                onPointerDown={(e) => {
                                    if (canDrag && onPiecePointerDown) {
                                        if (isEditMode) e.preventDefault();
                                        onPiecePointerDown(owner, piece, e);
                                    }
                                }}
                                onClick={() => {
                                    if (!isEditMode && canSelect) onHandSelect?.(piece);
                                }}
                                disabled={isDisabled}
                                className={cn(
                                    "relative rounded-lg border-2 transition-all",
                                    // 縦の駒台では駒を行の中に置かず、行の高さの分の隙間を下に作らない
                                    // （7 種類並べても盤の高さに収める）。
                                    vertical && "flex",
                                    spreadsPieces &&
                                        "flex min-w-0 flex-1 items-center justify-center self-stretch",
                                    // タッチ選択・長押しメニュー防止
                                    "select-none [-webkit-touch-callout:none]",
                                    // 局面編集では、駒を続けて動かすので画面を送らせない
                                    isEditMode && canDrag ? "touch-none" : "touch-manipulation",
                                    containerConfig.buttonPadding,
                                    selected
                                        ? "border-wafuu-shu bg-wafuu-kin/20"
                                        : "border-transparent",
                                    count > 0 ? "opacity-100" : "opacity-40",
                                    (canDrag || canSelect) &&
                                        "cursor-pointer hover:bg-wafuu-kin/10",
                                    isEditMode &&
                                        "aria-expanded:bg-wafuu-kin/20 aria-expanded:opacity-100",
                                )}
                            >
                                <PieceToken
                                    pieceType={piece}
                                    owner={owner}
                                    count={count}
                                    flipBoard={flipBoard}
                                    size={tokenSize}
                                    inlineCount={inlineCount}
                                    // 1 枚なら数は要らない。ただし編集中や、持っていない駒も並べる画面では、
                                    // 0 と 1 を見分けられるよう数を出す。
                                    showCount={isEditMode || count > 1 || !shouldHideEmptyPieces}
                                />
                            </button>
                        );
                        const control =
                            isEditMode && onIncrement && onDecrement ? (
                                <HandPieceAdjuster
                                    key={`${owner}-${piece}`}
                                    owner={owner}
                                    piece={piece}
                                    count={count}
                                    remaining={getBoxRemaining?.(piece) ?? 0}
                                    label={countLabel}
                                    // 盤と操作の欄をなるべく覆わないよう、持ち主の側へ開く。
                                    side={
                                        vertical
                                            ? verticalAlign === "end"
                                                ? "right"
                                                : "left"
                                            : "top"
                                    }
                                    onIncrement={() => onIncrement(piece)}
                                    onDecrement={() => onDecrement(piece)}
                                >
                                    {pieceButton}
                                </HandPieceAdjuster>
                            ) : (
                                pieceButton
                            );
                        if (isCompactLayout) return control;
                        return (
                            // 個数の札が隣の駒に重ならないよう、駒ごとに右を空ける。
                            <div key={`${owner}-${piece}`} className="flex items-center gap-px">
                                {control}
                                <div className="h-8 w-5" />
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
    return reservesHeight ? (
        // 空の段と同じく縦の中央に置き、駒を取ったときに先後の印が上下に動かないようにする。
        <div className={cn("flex w-full items-center", reservedRowHeight)}>{content}</div>
    ) : (
        content
    );
}
