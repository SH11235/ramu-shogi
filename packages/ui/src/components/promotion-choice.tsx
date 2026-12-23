import type { Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type KeyboardEvent, type ReactElement, useEffect, useRef } from "react";
import type { ShogiBoardPiece } from "./shogi-board";
import { getPieceImagePath } from "./shogi-match/utils/constants";

/** 盤の向きに合わせて、その側の駒を逆さに描くか */
function isUpsideDown(owner: Player, flipBoard: boolean): boolean {
    return flipBoard ? owner === "sente" : owner === "gote";
}

/** 盤の上に出す、成り・不成を選ぶ 2 つのボタン。動かす駒が分かれば、成った後の駒と成らない駒の絵で見せる。 */
export function PromotionButtons({
    piece,
    flipBoard,
    onChoose,
    onKeyDown,
}: {
    piece: Pick<ShogiBoardPiece, "owner" | "type"> | null;
    flipBoard: boolean;
    onChoose: (promote: boolean) => void;
    /** 確定以外のキー（取り消しなど） */
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}): ReactElement {
    const promoteRef = useRef<HTMLButtonElement>(null);
    // キーで指している人が、行き先を決めた手からそのまま選べる・Esc で取り消せるようにする。
    useEffect(() => promoteRef.current?.focus({ preventScroll: true }), []);
    return (
        // 2 つの札を 1 枚の紙にまとめ、札の間から盤の駒が覗かないようにする。
        <div className="flex min-w-0 flex-1 divide-x divide-border overflow-hidden rounded-md border border-wafuu-sumi/40 bg-background shadow-popover">
            {[true, false].map((promote) => (
                <button
                    key={String(promote)}
                    type="button"
                    ref={promote ? promoteRef : undefined}
                    onClick={(event) => {
                        event.stopPropagation();
                        onChoose(promote);
                    }}
                    onKeyDown={(event) => {
                        if (/^(Arrow|Home$|End$)/.test(event.key)) {
                            // 盤の外へ伝わると、研究ノートでは棋譜送りになって選択が消える。
                            event.preventDefault();
                            event.stopPropagation();
                            const { currentTarget: button } = event;
                            const next =
                                event.key === "ArrowLeft"
                                    ? button.previousElementSibling
                                    : event.key === "ArrowRight"
                                      ? button.nextElementSibling
                                      : null;
                            if (next instanceof HTMLElement) next.focus();
                            return;
                        }
                        if (event.key !== "Enter" && event.key !== " ") {
                            onKeyDown(event);
                            return;
                        }
                        event.preventDefault();
                        event.stopPropagation();
                        // 行き先を決めた Enter の押しっぱなしで、そのまま成りまで決めない。
                        if (!event.repeat) onChoose(promote);
                    }}
                    aria-label={t(
                        promote
                            ? "match.board.promoteButton"
                            : "match.board.declinePromotionButton",
                    )}
                    className="flex min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-0.5 p-1 text-xs font-semibold leading-none text-wafuu-sumi transition-colors hover:bg-wafuu-kin/20 active:bg-wafuu-kin/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                    {piece && (
                        <img
                            src={getPieceImagePath(piece.owner, piece.type, promote)}
                            alt=""
                            draggable={false}
                            className={cn(
                                "min-h-0 w-full flex-1 object-contain drop-shadow-piece",
                                isUpsideDown(piece.owner, flipBoard) && "-rotate-180",
                            )}
                        />
                    )}
                    {/* マスの小さい盤では、文字を省いて絵を大きく見せる（読み上げの名前は残る）。 */}
                    <span
                        className={
                            piece ? "hidden @[8.5rem]/promotion:inline" : "whitespace-nowrap"
                        }
                    >
                        {t(
                            promote
                                ? "match.board.promoteShortButton"
                                : "match.board.declinePromotionShortButton",
                        )}
                    </span>
                </button>
            ))}
        </div>
    );
}
