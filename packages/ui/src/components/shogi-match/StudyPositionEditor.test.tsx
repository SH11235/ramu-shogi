import { createInitialPositionState, createKifuTree } from "@shogi/app-core";
import { act, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import type { ShogiMatch } from "../shogi-match";
import { StudyPositionEditor } from "./StudyPositionEditor";

let match: ComponentProps<typeof ShogiMatch>;
vi.mock("../shogi-match", () => ({
    ShogiMatch: (props: ComponentProps<typeof ShogiMatch>) => {
        match = props;
        return null;
    },
}));

const TWO_KINGS = "4k4/9/9/9/9/9/9/9/4K4 b - 1";

it("続けて押しても、作り終えるまでは 1 つしか作らず、終わればまた押せる", async () => {
    let finish = () => {};
    const onCreate = vi.fn(
        () =>
            new Promise<void>((resolve) => {
                finish = resolve;
            }),
    );
    const onPositionChange = vi.fn();
    render(
        <StudyPositionEditor
            engineOptions={[]}
            manifestUrl=""
            initialSfen={TWO_KINGS}
            onPositionChange={onPositionChange}
            onCreate={onCreate}
            onCancel={vi.fn()}
        />,
    );
    expect(match.initialReview).toEqual({ sfen: TWO_KINGS, moves: [] });
    act(() => match.onPlayStartEdited?.({ sfen: TWO_KINGS, moves: [], editing: true }));
    act(() => match.onPlayStartEdited?.(null));
    expect(onPositionChange.mock.calls).toEqual([[TWO_KINGS], [null]]);

    const tree = createKifuTree(createInitialPositionState(), "startpos");
    act(() => {
        match.onOpenAsStudy?.(tree, {});
        match.onOpenAsStudy?.(tree, {});
    });
    expect(onCreate).toHaveBeenCalledExactlyOnceWith(tree);
    expect(match.studyPosition?.creating).toBe(true);
    await act(async () => finish());
    expect(match.studyPosition?.creating).toBe(false);
    act(() => match.onOpenAsStudy?.(tree, {}));
    expect(onCreate).toHaveBeenCalledTimes(2);
});
