import { listLegalMoves, type PieceType, type Square } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { PawStamp } from "@shogi/ui/components/paw-stamp";
import { ShogiBoard } from "@shogi/ui/components/shogi-board";
import { readyForTouchDrag } from "@shogi/ui/components/shogi-match/dnd/readyForTouchDrag";
import { useMoveDrag } from "@shogi/ui/components/shogi-match/hooks/useMoveDrag";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import type { Selection } from "@shogi/ui/components/shogi-match/types";
import { getPieceImagePath, PIECE_LABELS } from "@shogi/ui/components/shogi-match/utils/constants";
import { boardToGrid } from "@shogi/ui/components/shogi-match/utils/positionUtils";
import {
    type ReactElement,
    type ReactNode,
    type RefObject,
    useEffect,
    useRef,
    useState,
} from "react";
import { flushSync } from "react-dom";
import { stampOffset } from "./stampOffset";
import { TsumeSteps } from "./TsumeSteps";
import { TSUME_BOARD_CLASS, TSUME_HAND_ROW_CLASS, TSUME_NOTE_ROW_CLASS } from "./tsumeLayout";
import {
    attack,
    givesCheck,
    respond,
    solutionStates,
    startTsume,
    type TsumeProblem,
    takeBack,
} from "./tsumePlay";
import { useMoveSlide } from "./useMoveSlide";

const HAND_ORDER: readonly PieceType[] = ["R", "B", "G", "S", "N", "L", "P"];
/** 受け方が応じるまでの間。自分の手が置かれたのを見てから動く */
const REPLY_DELAY_MS = 420;
/** 答えを見せるときの、攻め方の手の間 */
const DEMO_DELAY_MS = 900;
/** 操作のボタンが入れ替わった直後の押下は、前のボタンへの連打とみなして受けない */
const DOUBLE_TAP_MS = 500;

/** 正解手順を見返しているときの、盤に出す手数 */
interface Review {
    ply: number;
    playing: boolean;
    /** 1 手だけ進めたか (戻したときと飛ばしたときは駒を滑らせない) */
    forward: boolean;
}

interface TsumeBoardProps {
    problem: TsumeProblem;
    /** 駒を動かしたか、答えを見たとき */
    onTry: (by: "move" | "answer") => void;
    /** 詰まない手を指したとき */
    onMiss: () => void;
    /** 自分で詰ませたとき (答えを見たときは呼ばない) */
    onSolved: () => void;
    /** 操作のボタンが入れ替わった時刻。次へ進むと盤が作り直されるので、親が持つ */
    changedAtRef: RefObject<number>;
    /** 次へ進むと押したボタンごと盤が作り直されるので、フォーカスの行き先を親に決めてもらう */
    onLeave: () => void;
    /** 詰んだあとに出す、次へ進む操作。答えを見て終えたときは控えめに出す */
    next: (solvedByUser: boolean) => ReactNode;
}

const matchesSelection = (move: string, selection: Selection): boolean =>
    selection.kind === "hand"
        ? move.startsWith(`${selection.piece}*`)
        : move.startsWith(selection.square);

/** 1 問を盤の上で解く。問題を変えるときは key で作り直す */
export function TsumeBoard({
    problem,
    onTry,
    onMiss,
    onSolved,
    changedAtRef,
    onLeave,
    next,
}: TsumeBoardProps): ReactElement {
    const [play, setPlay] = useState(() => startTsume(problem));
    const [selection, setSelection] = useState<Selection | null>(null);
    const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
    /** 王手でない手を指そうとしたか。次に盤か持ち駒を押すまで理由を出す */
    const [refused, setRefused] = useState(false);
    /** 盤に出ているのが、「1手戻す」で戻った局面か */
    const [rewound, setRewound] = useState(false);
    const [solution] = useState(() => solutionStates(problem));
    /** 解き終えるか答えを見るまでは null */
    const [review, setReview] = useState<Review | null>(null);
    const boardRef = useRef<HTMLDivElement>(null);
    const solutionRef = useRef<HTMLButtonElement>(null);
    const { phase } = play;
    const { position, lastMove } = review ? solution[review.ply] : play;
    const lastPly = problem.line.length;
    const solvedByUser = phase === "solved";
    const playing = review?.playing ?? false;
    const mated = review?.ply === lastPly;
    const moveNotation = useMoveDisplayNotation();
    const placedRef = useRef(false);
    useMoveSlide(boardRef, lastMove, review?.forward ?? !rewound, placedRef);

    useEffect(() => {
        if (phase === "defend") {
            const timer = setTimeout(
                () => setPlay((state) => respond(problem, state)),
                REPLY_DELAY_MS,
            );
            return () => clearTimeout(timer);
        }
    }, [phase, problem]);

    useEffect(() => {
        if (!review?.playing) return;
        const ply = review.ply + 1;
        const timer = setTimeout(
            () => setReview({ ply, playing: ply < lastPly, forward: true }),
            review.ply % 2 === 0 ? DEMO_DELAY_MS : REPLY_DELAY_MS,
        );
        return () => clearTimeout(timer);
    }, [review, lastPly]);

    const canMove = phase === "attack" && !review;
    const legalMoves = canMove ? listLegalMoves(position) : [];
    const movesOf = (picked: Selection | null) =>
        legalMoves.filter((move) => picked && matchesSelection(move, picked));
    const targets = new Set(
        movesOf(selection)
            .filter((move) => givesCheck(position, move))
            .map((move) => move.slice(2, 4)),
    );
    const shadowPiece =
        selection?.kind === "hand"
            ? { owner: "sente" as const, type: selection.piece }
            : selection && position.board[selection.square as Square];
    // 外れたことは、王手が尽きるまで知らせない。知らせると、考える前に答えの手がかりになる
    const outOfChecks =
        play.missed && canMove && !legalMoves.some((move) => givesCheck(position, move));

    const clearSelection = () => {
        setSelection(null);
        setPromotion(null);
        setRefused(false);
    };
    /** `placed` は、駒を掴んで行き先まで運んだか */
    const playMove = (move: string, placed = false) => {
        if (!givesCheck(position, move)) {
            // 駒は選んだままにして、続けて別のマスを押せるようにする
            setPromotion(null);
            setRefused(true);
            return;
        }
        placedRef.current = placed;
        const after = attack(problem, play, move);
        onTry("move");
        if (after.missed && !play.missed) onMiss();
        clearSelection();
        setRewound(false);
        setPlay(after);
        if (after.phase === "solved") {
            setReview({ ply: lastPly, playing: false, forward: true });
            onSolved();
        }
    };
    const isDoubleTap = () => performance.now() - changedAtRef.current < DOUBLE_TAP_MS;
    // 問題図にある駒は、使い切ってもほかの駒が残る間は場所を残す。途中で取った駒はその後ろに足す
    const initialHand = solution[0].position.hands.sente;
    const hand = position.hands.sente;
    const handPieces = HAND_ORDER.some((piece) => hand[piece])
        ? [
              ...HAND_ORDER.filter((piece) => initialHand[piece]),
              ...HAND_ORDER.filter((piece) => !initialHand[piece] && hand[piece]),
          ]
        : [];

    /** 枚数の数字は、答えの途中で 2 枚以上になる駒ではいつも場所を取り、1 枚に減っても隣の駒を動かさない */
    const stacks = (piece: PieceType): boolean =>
        solution.some((state) => (state.position.hands.sente[piece] ?? 0) > 1);

    const undo = () => {
        const before = takeBack(play);
        clearSelection();
        setRewound(true);
        setPlay(before);
        if (before.past.length > 0) return;
        // 押したボタンが消えるので、隣に残る「答え」へフォーカスを移す
        solutionRef.current?.focus({ preventScroll: true });
        changedAtRef.current = performance.now();
    };
    const restart = (showAnswer: boolean) => {
        clearSelection();
        if (showAnswer) onTry("answer");
        else changedAtRef.current = performance.now();
        setReview(showAnswer ? { ply: 0, playing: true, forward: true } : null);
        setPlay(startTsume(problem));
    };

    /** `grabbed` は、掴んで離したときの、掴んだ駒 (選んでいる駒の代わりに使う) */
    const selectSquare = (id: string, shiftKey?: boolean, grabbed?: Selection) => {
        const square = id as Square;
        if (!canMove) return;
        if (promotion) return clearSelection();
        setRefused(false);
        const picked = grabbed ?? selection;
        const moves = movesOf(picked).filter((move) => move.slice(2, 4) === square);
        if (picked && moves.length > 0) {
            const promoting = moves.find((move) => move.endsWith("+"));
            const placed = grabbed !== undefined;
            if (promoting && shiftKey) return playMove(promoting, placed);
            const checks = moves.some((move) => givesCheck(position, move));
            if (checks && moves.length > 1 && picked.kind === "square") {
                return setPromotion({ from: picked.square as Square, to: square });
            }
            return playMove(moves[0], placed);
        }
        const isSelected = picked?.kind === "square" && picked.square === square;
        setSelection(
            !isSelected && position.board[square]?.owner === "sente"
                ? { kind: "square", square }
                : null,
        );
    };
    const moveDrag = useMoveDrag({
        enabled: canMove && !promotion,
        position,
        positionKey: `${play.ply}:${play.past.length}`,
        setSelection: (picked) => {
            setRefused(false);
            setSelection(picked);
        },
        onSquareSelect: selectSquare,
        flipBoard: false,
    });
    const { onPiecePointerDown, onHandPiecePointerDown } = moveDrag.handlers;

    const status = refused
        ? t("tsume.notCheckResult")
        : phase === "strayMate"
          ? t("tsume.strayMateResult")
          : outOfChecks
            ? t("tsume.noMoreChecksResult")
            : "";

    const movedTo = lastMove?.to;
    const moved = movedTo && position.board[movedTo];
    /** 盤の動きを見ない人へ、直前に動いた駒をマスの読み上げと同じ言葉で伝える */
    const movedLabel = moved
        ? t("match.board.occupiedCellLabel", {
              square: movedTo,
              side: t(moved.owner === "sente" ? "common.senteLabel" : "common.goteLabel"),
              piece: PIECE_LABELS[moved.type],
              state: moved.promoted ? "promoted" : "normal",
              promotion: "unavailable",
          })
        : "";

    return (
        <div className="flex flex-col landscape-phone:contents">
            {moveDrag.layer}
            <section
                ref={boardRef}
                aria-label={t("tsume.boardLabel")}
                className={TSUME_BOARD_CLASS}
            >
                <ShogiBoard
                    grid={boardToGrid(position.board)}
                    showBoardLabels
                    balanceBottomLabelSpace={false}
                    moveNotation={moveNotation}
                    selectedSquare={selection?.kind === "square" ? selection.square : null}
                    lastMove={lastMove}
                    promotionSquare={promotion?.to ?? null}
                    onPromotionChoice={(promote) =>
                        promotion &&
                        playMove(`${promotion.from}${promotion.to}${promote ? "+" : ""}`)
                    }
                    onCancelSelection={clearSelection}
                    onSelect={selectSquare}
                    onPiecePointerDown={onPiecePointerDown}
                    moveShadow={shadowPiece ? { piece: shadowPiece, targets } : null}
                    overlay={
                        solvedByUser &&
                        mated && (
                            <PawStamp
                                label={t("match.result.mateStamp")}
                                offset={stampOffset(position.board)}
                            />
                        )
                    }
                />
            </section>
            <div className={TSUME_HAND_ROW_CLASS}>
                <span aria-hidden className="text-xl leading-none text-wafuu-shu">
                    ☗
                </span>
                {/* 持ち駒が多く右のボタンが長いときは、駒の側を縮める */}
                <div
                    ref={onHandPiecePointerDown ? readyForTouchDrag : undefined}
                    className="flex min-w-0 gap-1"
                >
                    {handPieces.map((piece) => {
                        const count = hand[piece] ?? 0;
                        const selected = selection?.kind === "hand" && selection.piece === piece;
                        return (
                            <button
                                key={piece}
                                type="button"
                                disabled={count === 0 || !canMove}
                                aria-pressed={selected}
                                aria-label={t("match.handPieces.pieceCountLabel", {
                                    side: t("common.senteLabel"),
                                    piece: PIECE_LABELS[piece],
                                    count,
                                })}
                                onPointerDown={(event) =>
                                    onHandPiecePointerDown?.("sente", piece, event)
                                }
                                onClick={() => {
                                    setPromotion(null);
                                    setRefused(false);
                                    setSelection(selected ? null : { kind: "hand", piece });
                                }}
                                className={cn(
                                    "relative flex h-[calc(var(--shogi-cell-size,48px)*0.9)] min-w-0 items-center rounded-md px-0.5 @max-[18.5rem]/hand:px-0",
                                    // タッチ選択・長押しメニュー防止
                                    "touch-manipulation select-none [-webkit-touch-callout:none]",
                                    count === 0 && "invisible",
                                    selected
                                        ? "bg-wafuu-kin ring-2 ring-shogi-selected-ring"
                                        : canMove && "hover:bg-wafuu-washi-warm",
                                )}
                            >
                                <img
                                    src={getPieceImagePath("sente", piece)}
                                    alt=""
                                    draggable={false}
                                    className="h-[calc(var(--shogi-cell-size,48px)*0.82)] w-[calc(var(--shogi-cell-size,48px)*0.82)] min-w-0 object-contain drop-shadow-piece"
                                />
                                {(count > 1 || stacks(piece)) && (
                                    <span
                                        className={cn(
                                            "self-end pb-0.5 text-sm font-bold leading-none tabular-nums text-wafuu-sumi",
                                            count < 2 && "invisible",
                                        )}
                                    >
                                        {count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
                <span
                    role="status"
                    className="ml-auto shrink-0 whitespace-nowrap pr-1 text-sm font-semibold text-wafuu-sumi @max-[17.75rem]/hand:pr-0"
                >
                    {/* 目に見える形は、詰みは盤の判子、外れの理由は下の行に出す */}
                    <span
                        className={cn(
                            (solvedByUser || !review) && "sr-only",
                            "@max-[18.5rem]/hand:sr-only",
                        )}
                    >
                        {review ? mated && t("match.result.mateLabel") : status}
                    </span>
                    <span className="sr-only">
                        {review?.ply === 0 && !playing
                            ? t("match.engineReading.startPositionLabel")
                            : movedLabel}
                    </span>
                </span>
                {review && !playing ? (
                    <>
                        <Button
                            ref={(button) => {
                                // 押していた「答え」が消えて、フォーカスの行き先が無くなったとき
                                if (document.activeElement === document.body) {
                                    button?.focus({ preventScroll: true });
                                }
                            }}
                            variant={solvedByUser ? "ghost" : "outline"}
                            size="sm"
                            className="max-lg:px-2"
                            onClick={() => {
                                // 押したボタンは消えるので、代わりに出る「答え」へフォーカスを移す
                                flushSync(() => restart(false));
                                solutionRef.current?.focus({ preventScroll: true });
                            }}
                        >
                            {t("tsume.retry")}
                        </Button>
                        <span
                            className="contents"
                            onClickCapture={() => {
                                changedAtRef.current = performance.now();
                                onLeave();
                            }}
                        >
                            {next(solvedByUser)}
                        </span>
                    </>
                ) : (
                    <>
                        {!review && play.past.length > 0 && (
                            <Button
                                variant="outline"
                                size="sm"
                                className="max-lg:px-2 @max-[17.75rem]/hand:px-1"
                                onClick={undo}
                            >
                                {t("tsume.takeBack")}
                            </Button>
                        )}
                        <Button
                            ref={solutionRef}
                            variant="outline"
                            size="sm"
                            aria-disabled={playing}
                            className="aria-disabled:opacity-50 max-lg:px-2 @max-[17.75rem]/hand:px-1"
                            data-usage-action="tsume.solution"
                            onClick={() => playing || isDoubleTap() || restart(true)}
                        >
                            {t("tsume.solution")}
                        </Button>
                    </>
                )}
            </div>
            {/* 手順を出す前から場所を取り、解く前後で下の並びを動かさない */}
            <div className={cn(TSUME_NOTE_ROW_CLASS, "@container")}>
                {status && (
                    <p
                        aria-hidden
                        className="flex h-full items-center text-balance text-sm font-semibold leading-tight text-wafuu-sumi"
                    >
                        {status}
                    </p>
                )}
                {!review && !status && play.past.length === 0 && (
                    <p className="flex h-full items-center text-sm text-wafuu-sumi-light">
                        {t("tsume.hint")}
                    </p>
                )}
                {review && (
                    <TsumeSteps
                        problem={problem}
                        states={solution}
                        ply={review.ply}
                        revealed={playing ? review.ply : lastPly}
                        onSelect={(ply) =>
                            setReview({ ply, playing: false, forward: ply === review.ply + 1 })
                        }
                    />
                )}
            </div>
        </div>
    );
}
