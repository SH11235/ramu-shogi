import { createInitialPositionState, createKifuTree } from "@shogi/app-core";
import type { StudySync } from "@shogi/study-client";
import type { StudyPositionEditor } from "@shogi/ui";
import { act, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import { StudyPositionView } from "./StudyPositionView";

let editor: ComponentProps<typeof StudyPositionEditor>;
vi.mock("@shogi/ui", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/ui")>()),
    StudyPositionEditor: (props: ComponentProps<typeof StudyPositionEditor>) => {
        editor = props;
        return null;
    },
}));

const createStudyFromKifuTree = vi.fn();
vi.mock("@shogi/ui/study/entry", () => ({
    createStudyFromKifuTree: (...args: unknown[]) => createStudyFromKifuTree(...args),
}));

const sync = {} as StudySync;
const tree = createKifuTree(createInitialPositionState(), "startpos");

const renderView = () => {
    createStudyFromKifuTree.mockReset().mockResolvedValue({ studyId: "new-study" });
    const onOpenStudy = vi.fn();
    const view = render(
        <StudyPositionView
            sync={sync}
            engineOptions={[]}
            onOpenStudy={onOpenStudy}
            onCancel={vi.fn()}
        />,
    );
    return { ...view, onOpenStudy };
};

it("並べた局面を、この端末の新しいノートとして保存して開く", async () => {
    const { onOpenStudy } = renderView();
    await act(() => editor.onCreate(tree));
    expect(createStudyFromKifuTree).toHaveBeenCalledWith(tree, {}, { sync });
    expect(onOpenStudy).toHaveBeenCalledExactlyOnceWith("new-study");
});

it("作れなければ理由を出し、待つ間にやめていたら開かない", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { onOpenStudy, unmount } = renderView();
    createStudyFromKifuTree.mockRejectedValueOnce(new Error("保存できません"));
    await act(() => editor.onCreate(tree));
    expect(screen.getByRole("alert").textContent).toContain("保存できません");

    const creating = editor.onCreate(tree);
    unmount();
    await creating;
    expect(onOpenStudy).not.toHaveBeenCalled();
});
