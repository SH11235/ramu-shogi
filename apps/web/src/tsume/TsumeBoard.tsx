import { listLegalMoves, type PieceType, type Square } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { PawStamp } from "@shogi/ui/components/paw-stamp";
import { ShogiBoard } from "@shogi/ui/components/shogi-board";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { getPieceImagePath, PIECE_LABELS } from "@shogi/ui/components/shogi-match/utils/constants";
import { boardToGrid } from "@shogi/ui/components/shogi-match/utils/positionUtils";
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { stampOffset } from "./stampOffset";
import { TsumeSteps } from "./TsumeSteps";
import { TSUME_BOARD_CLASS, TSUME_HAND_ROW_CLASS, TSUME_NOTE_ROW_CLASS } from "./tsumeLayout";
import {
    attack,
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
/** 局面が変わった直後の押下は、前の画面へ向けた連打とみなして受けない */
const DOUBLE_TAP_MS = 500;

/** 正解手順を見返しているときの、盤に出す手数 */
interface Review {
    ply: number;
    playing: boolean;
    /** 1 手だけ進めたか (戻したときと飛ばしたときは駒を滑らせない) */
    forward: boolean;
}

type Selection = { kind: "square"; square: Square } | { kind: "hand"; piece: PieceType };

interface TsumeBoardProps {
    problem: TsumeProblem;
    /** 駒を動かしたか、答えを見たとき */
    onTry: (by: "move" | "answer") => void;
    /** 詰まない手を指したとき */
    onMiss: () => void;
    /** 自分で詰ませたとき (答えを見たときは呼ばない) */
    onSolved: () => void;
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
    onLeave,
    next,
}: TsumeBoardProps): ReactElement {
    const [play, setPlay] = useState(() => startTsume(problem));
    const [selection, setSelection] = useState<Selection | null>(null);
    const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
    const [solution] = useState(() => solutionStates(problem));
    /** 解き終えるか答えを見るまでは null */
    const [review, setReview] = useState<Review | null>(null);
    const changedAt = useRef(0);
    const boardRef = useRef<HTMLDivElement>(null);
    const solutionRef = useRef<HTMLButtonElement>(null);
    const { phase } = play;
    const { position, lastMove } = review ? solution[review.ply] : play;
    const lastPly = problem.line.length;
    const solvedByUser = phase === "solved";
    const reviewing = review !== null;
    const playing = review?.playing ?? false;
    const mated = review?.ply === lastPly;
    const moveNotation = useMoveDisplayNotation();
    useMoveSlide(boardRef, lastMove, review?.forward ?? true);

    useEffect(() => {
        changedAt.current = performance.now();
    }, [phase, reviewing]);

    useEffect(() => {
        if (phase === "defend" || phase === "wrong") {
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
    const selectable = legalMoves.filter((move) => selection && matchesSelection(move, selection));
    const targets = new Set(selectable.map((move) => move.slice(2, 4)));
    const shadowPiece =
        selection?.kind === "hand"
            ? { owner: "sente" as const, type: selection.piece }
            : selection && position.board[selection.square];
    const missed = phase === "escaped" || phase === "noCheck";

    const clearSelection = () => {
        setSelection(null);
        setPromotion(null);
    };
    const playMove = (move: string) => {
        const after = attack(problem, play, move);
        onTry("move");
        if (after.phase === "wrong" || after.phase === "escaped" || after.phase === "noCheck") {
            onMiss();
        }
        clearSelection();
        setPlay(after);
        if (after.phase === "solved") {
            setReview({ ply: lastPly, playing: false, forward: true });
            onSolved();
        }
    };
    const isDoubleTap = () => performance.now() - changedAt.current < DOUBLE_TAP_MS;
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

    /** 誤った手を戻し、押した駒が攻め方のものならそのまま選ぶ */
    const undo = (next: Selection | null = null) => {
        const before = takeBack(play);
        const owned =
            next?.kind === "square"
                ? before.position.board[next.square]?.owner === "sente"
                : next !== null;
        setPlay(before);
        setSelection(owned ? next : null);
    };
    const restart = (showAnswer: boolean) => {
        clearSelection();
        if (showAnswer) onTry("answer");
        setReview(showAnswer ? { ply: 0, playing: true, forward: true } : null);
        setPlay(startTsume(problem));
    };

    const selectSquare = (id: string, shiftKey?: boolean) => {
        const square = id as Square;
        if (missed) return isDoubleTap() ? undefined : undo({ kind: "square", square });
        if (!canMove) return;
        if (promotion) return clearSelection();
        if (selection && targets.has(square)) {
            const moves = selectable.filter((move) => move.slice(2, 4) === square);
            const promoting = moves.find((move) => move.endsWith("+"));
            if (promoting && shiftKey) return playMove(promoting);
            if (moves.length > 1 && selection.kind === "square") {
                return setPromotion({ from: selection.square, to: square });
            }
            return playMove(moves[0]);
        }
        const isSelected = selection?.kind === "square" && selection.square === square;
        setSelection(
            !isSelected && position.board[square]?.owner === "sente"
                ? { kind: "square", square }
                : null,
        );
    };

    const status = {
        attack: "",
        defend: "",
        wrong: "",
        escaped: t("tsume.noMateResult"),
        noCheck: t("tsume.notCheckResult"),
        solved: "",
    }[phase];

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
                <div className="flex min-w-0 gap-1">
                    {handPieces.map((piece) => {
                        const count = hand[piece] ?? 0;
                        const selected = selection?.kind === "hand" && selection.piece === piece;
                        return (
                            <button
                                key={piece}
                                type="button"
                                disabled={count === 0 || (!canMove && !missed)}
                                aria-pressed={selected}
                                aria-label={t("match.handPieces.pieceCountLabel", {
                                    side: t("common.senteLabel"),
                                    piece: PIECE_LABELS[piece],
                                    count,
                                })}
                                onClick={() => {
                                    if (missed)
                                        return isDoubleTap() || undo({ kind: "hand", piece });
                                    setPromotion(null);
                                    setSelection(selected ? null : { kind: "hand", piece });
                                }}
                                className={cn(
                                    "relative flex h-[calc(var(--shogi-cell-size,48px)*0.9)] min-w-0 items-center rounded-md px-0.5 @max-[18.5rem]/hand:px-0",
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
                        <span className="contents" onClickCapture={onLeave}>
                            {next(solvedByUser)}
                        </span>
                    </>
                ) : (
                    <>
                        {missed && (
                            <Button
                                variant="outline"
                                size="sm"
                                className="max-lg:px-2 @max-[17.75rem]/hand:px-1"
                                onClick={() => {
                                    undo();
                                    // 押したボタンは消えるので、隣に残る「答え」へフォーカスを移す
                                    solutionRef.current?.focus({ preventScroll: true });
                                }}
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
                {missed && (
                    <p
                        aria-hidden
                        className="flex h-full items-center text-balance text-sm font-semibold leading-tight text-wafuu-sumi"
                    >
                        {status}
                    </p>
                )}
                {!review && phase === "attack" && play.ply === 0 && (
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
