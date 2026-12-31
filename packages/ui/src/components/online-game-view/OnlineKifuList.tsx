import type { PositionState } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useRef } from "react";
import { useFollowCurrentMove } from "../shogi-match/hooks/useFollowCurrentMove";
import type { MoveDisplayNotation } from "../shogi-match/moveDisplayNotation";
import { formatRecordMove } from "../shogi-match/utils/kifFormat";

interface OnlineKifuListProps {
    moveNotation?: MoveDisplayNotation;
    usiMoveLog: ReadonlyArray<{ usi: string }>;
    positionHistory: ReadonlyArray<PositionState>;
    currentPly: number;
    /** 押せないときは、手を選んでも見ている局面を変えない */
    disabled: boolean;
    /** null は最新局面に追従する */
    onSelectPly: (navIndex: number | null) => void;
}

/** 右の列とスマホの BottomSheet で共通に出す棋譜の一覧。親の高さいっぱいに広がり、この中だけが送れる */
export function OnlineKifuList({
    moveNotation = "japanese",
    usiMoveLog,
    positionHistory,
    currentPly,
    disabled,
    onSelectPly,
}: OnlineKifuListProps): ReactElement {
    const listRef = useRef<HTMLDivElement>(null);
    useFollowCurrentMove(listRef, { currentPly, moveCount: usiMoveLog.length });
    return (
        <div
            ref={listRef}
            // 高さが端数の箱では最後まで送っても 1px 未満が残るので、余白に受けて最新の手を欠かさない
            className="flex h-full min-h-0 flex-col gap-1 pb-px overflow-y-auto overscroll-contain"
        >
            {usiMoveLog.length === 0 ? (
                <p className="text-sm text-wafuu-sumi-light text-center py-4">
                    {t("onlineGame.kifu.emptyMessage")}
                </p>
            ) : (
                usiMoveLog.map((entry, i) => {
                    const ply = i + 1;
                    const pos = positionHistory[i];
                    const moveText = pos
                        ? formatRecordMove(moveNotation, entry.usi, pos.turn, pos.board)
                        : entry.usi;
                    const isCurrentPly = currentPly === ply;
                    return (
                        <button
                            key={ply}
                            type="button"
                            disabled={disabled}
                            aria-current={isCurrentPly ? "true" : undefined}
                            onClick={() =>
                                onSelectPly(ply >= positionHistory.length - 1 ? null : ply)
                            }
                            className={`flex shrink-0 gap-2 text-xs px-2 py-1 rounded text-left transition-colors focus-visible:focus-ring-inset ${
                                isCurrentPly
                                    ? "bg-wafuu-kincha/20 text-wafuu-kincha font-medium"
                                    : "hover:bg-muted disabled:cursor-default"
                            }`}
                        >
                            <span className="text-wafuu-sumi-light w-6 shrink-0 tabular-nums">
                                {ply}.
                            </span>
                            <span>{moveText}</span>
                        </button>
                    );
                })
            )}
        </div>
    );
}
