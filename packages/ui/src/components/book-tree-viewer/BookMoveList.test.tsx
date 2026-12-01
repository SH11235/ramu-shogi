import {
    createBookTreeBuilder,
    createInitialPositionState,
    parseBook,
    positionToBookKey,
} from "@shogi/app-core";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { BookMoveList } from "./BookMoveList";

it("深さがすべて0の定跡の指し手一覧では深さの列を省く", async () => {
    const key = positionToBookKey(createInitialPositionState());
    const book = parseBook(`sfen ${key}\n7g7f none 100 0 2\n2g2f none 50 0 1`);
    const builder = createBookTreeBuilder({ book, legalMoves: async () => [] });
    await builder.start();
    render(<BookMoveList tree={builder.tree} book={book} nodeId={0} onSelect={() => {}} />);
    expect(screen.getByRole("columnheader", { name: "評価値" })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "深さ" })).toBeNull();
});
