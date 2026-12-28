import type { PositionState } from "@shogi/app-core";

/** 手を指す側の印。 */
export const TurnMark = ({ turn }: { turn: PositionState["turn"] }) => (
    <span aria-hidden="true" className={turn === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"}>
        {turn === "sente" ? "☗" : "☖"}
    </span>
);
