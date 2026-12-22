import type { Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { KeyboardEvent, ReactElement, Ref } from "react";
import type { ShogiBoardPiece } from "./shogi-board";
import { getPieceImagePath } from "./shogi-match/utils/constants";

/** 盤の向きに合わせて、その側の駒を逆さに描くか */
function isUpsideDown(owner: Player, flipBoard: boolean): boolean {
    return flipBoard ? owner === "sente" : owner === "gote";
}

/** 成り・不成を選ぶ 2 つのボタン。動かす駒が分かれば、成った後の駒と成らない駒の絵で見せる。 */
export function PromotionButtons({
    piece,
    flipBoard,
    inline = false,
    promoteRef,
    onChoose,
    onKeyDown,
}: {
    piece: Pick<ShogiBoardPiece, "owner" | "type"> | null;
    flipBoard: boolean;
    /** 絵と文字を横に並べる（盤の外）。盤の上に出すときは狭いので縦に積む */
    inline?: boolean;
    promoteRef?: Ref<HTMLButtonElement>;
    /** `byKey` はキーで選んだか（呼び出し側がフォーカスの行き先を決める） */
    onChoose: (promote: boolean, byKey: boolean) => void;
    /** 確定以外のキー（取り消しなど） */
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}): ReactElement {
    return (
        // 2 つの札を 1 枚の紙にまとめ、札の間から盤の駒が覗かないようにする。
        <div
            className={cn(
                "flex min-w-0 flex-1 divide-x divide-border overflow-hidden rounded-md border border-wafuu-sumi/40 bg-background",
                inline ? "@container/choice h-12" : "shadow-popover",
            )}
        >
            {[true, false].map((promote) => (
                <button
                    key={String(promote)}
                    type="button"
                    ref={promote ? promoteRef : undefined}
                    onClick={(event) => {
                        event.stopPropagation();
                        onChoose(promote, false);
                    }}
                    onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") {
                            onKeyDown(event);
                            return;
                        }
                        event.preventDefault();
                        event.stopPropagation();
                        // 行き先を決めた Enter の押しっぱなしで、そのまま成りまで決めない。
                        if (!event.repeat) onChoose(promote, true);
                    }}
                    aria-label={t(
                        promote
                            ? "match.board.promoteButton"
                            : "match.board.declinePromotionButton",
                    )}
                    className={cn(
                        "flex min-w-0 flex-1 touch-manipulation items-center justify-center font-semibold text-wafuu-sumi transition-colors hover:bg-wafuu-kin/20 active:bg-wafuu-kin/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        inline
                            ? // 文字が絵の横に入らない幅では、切らずに絵の下へ折り返す。
                              "flex-wrap content-center gap-x-1 px-1 text-sm leading-none @[14.5rem]/choice:gap-x-1.5"
                            : "flex-col gap-0.5 p-1 text-xs leading-none",
                    )}
                >
                    {piece && (
                        <img
                            src={getPieceImagePath(piece.owner, piece.type, promote)}
                            alt=""
                            draggable={false}
                            className={cn(
                                "object-contain drop-shadow-piece",
                                inline
                                    ? "h-7 w-7 shrink-0 @[14.5rem]/choice:h-9 @[14.5rem]/choice:w-9"
                                    : "min-h-0 w-full flex-1",
                                isUpsideDown(piece.owner, flipBoard) && "-rotate-180",
                            )}
                        />
                    )}
                    {/* マスの小さい盤では、文字を省いて絵を大きく見せる（読み上げの名前は残る）。 */}
                    <span
                        className={cn(
                            inline || !piece
                                ? "whitespace-nowrap"
                                : "hidden @[8.5rem]/promotion:inline",
                        )}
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
