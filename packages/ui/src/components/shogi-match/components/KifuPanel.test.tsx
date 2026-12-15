import {
    addMove,
    applyMoveWithState,
    createInitialPositionState,
    createKifuTree,
    goToNode,
    type KifuTree,
} from "@shogi/app-core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KifMove } from "../utils/kifFormat";
import { KifCopyButton } from "./KifCopyButton";
import { KifuPanel } from "./KifuPanel";

afterEach(cleanup);

const MOVES: KifMove[] = [
    { ply: 1, kifText: "▲７六歩(77)", displayText: "☗7六歩(77)", usiMove: "7g7f", pv: ["3c3d"] },
    { ply: 2, kifText: "△３四歩(33)", displayText: "☖3四歩(33)", usiMove: "3c3d" },
];

function renderPanel() {
    const onPlySelect = vi.fn();
    const onMoveDetailSelect = vi.fn();
    const position = createInitialPositionState();
    render(
        <KifuPanel
            kifMoves={MOVES}
            currentPly={0}
            onPlySelect={onPlySelect}
            positionHistory={[position, position]}
            onMoveDetailSelect={onMoveDetailSelect}
        />,
    );
    return { onPlySelect, onMoveDetailSelect, position };
}

it("棋譜の設定をインライン分岐・分岐一覧・分岐の手順に使う", () => {
    const position = createInitialPositionState();
    const add = (tree: KifuTree, move: string) => {
        const before = tree.nodes.get(tree.currentNodeId)?.positionAfter;
        if (!before) throw new Error("position missing");
        const after = applyMoveWithState(before, move);
        if (!after.ok) throw new Error(move);
        return addMove(tree, move, after.next);
    };
    const opening = add(add(createKifuTree(position, "startpos"), "7g7f"), "3c3d");
    const main = add(opening, "2g2f");
    const variation = add(add(add(goToNode(main, opening.currentNodeId), "8h2b+"), "3a2b"), "B*5e");
    const storageKey = "shogi-display-settings";
    const previous = localStorage.getItem(storageKey);
    localStorage.setItem(storageKey, '{"moveNotation":"western"}');
    try {
        render(
            <KifuPanel
                kifMoves={MOVES}
                currentPly={0}
                kifuTree={goToNode(variation, variation.rootId)}
                branchMarkers={new Map([[2, 1]])}
            />,
        );
        fireEvent.click(screen.getByTitle("1つの分岐を開く"));
        expect(screen.getByText("☗ Bx22+")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: /分岐一覧/ }));
        const branch = screen.getByText("☗ Bx22+");
        fireEvent.click(branch);
        expect(screen.getByText("☖ Sx22")).toBeTruthy();
        expect(screen.getByText("☗ B*55")).toBeTruthy();
    } finally {
        if (previous === null) localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, previous);
    }
});

describe("KifuPanel: 指し手の行と読み筋", () => {
    it("文字付きのコピー操作で読み出した棋譜を渡し、成功を知らせる", async () => {
        const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
        try {
            render(<KifCopyButton getKif={() => "表示中の棋譜"} showLabel />);
            fireEvent.click(screen.getByRole("button", { name: "KIF形式でコピー" }));
            expect(await screen.findByText("コピーしました")).toBeTruthy();
            expect(writeText).toHaveBeenCalledWith("表示中の棋譜");
        } finally {
            writeText.mockRestore();
        }
    });

    it("コピーが拒否されたら設定を案内し、成功した再試行で案内を消す", async () => {
        const writeText = vi
            .spyOn(navigator.clipboard, "writeText")
            .mockRejectedValueOnce(new Error("denied"))
            .mockResolvedValue(undefined);
        try {
            render(<KifuPanel kifMoves={MOVES} currentPly={0} onCopyKif={() => "棋譜本文"} />);
            const button = screen.getByRole("button", { name: "KIF形式でコピー" });
            const feedback = screen.getByText(/棋譜をコピーできませんでした/);
            expect(feedback.classList.contains("invisible")).toBe(true);
            expect(screen.queryByRole("alert")).toBeNull();
            fireEvent.click(button);
            expect(await screen.findByRole("alert")).toBe(feedback);
            expect(feedback.classList.contains("invisible")).toBe(false);
            fireEvent.click(button);
            await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
            expect(feedback.classList.contains("invisible")).toBe(true);
            expect(writeText).toHaveBeenLastCalledWith("棋譜本文");
            expect(screen.getByRole("status").textContent).toBe("コピーしました");
        } finally {
            writeText.mockRestore();
        }
    });

    it("行を押すと、その局面へ移るだけで、読み筋は開かない", () => {
        const { onPlySelect, onMoveDetailSelect } = renderPanel();

        fireEvent.click(screen.getAllByRole("option")[0] as HTMLElement);

        expect(onPlySelect).toHaveBeenCalledWith(1);
        expect(onMoveDetailSelect).not.toHaveBeenCalled();
    });

    it("読み筋のある手は、行の右端のボタンで読み筋を開く（その局面へも移る）", () => {
        const { onPlySelect, onMoveDetailSelect, position } = renderPanel();

        fireEvent.click(screen.getByRole("button", { name: "1手目の読み筋を開く" }));

        expect(onPlySelect).toHaveBeenCalledTimes(1);
        expect(onPlySelect).toHaveBeenCalledWith(1);
        expect(onMoveDetailSelect).toHaveBeenCalledWith(MOVES[0], position);
        // 読み筋の無い手には、開くボタンを出さない。
        expect(screen.queryByRole("button", { name: "2手目の読み筋を開く" })).toBeNull();
    });

    it("読み筋のボタンでのキー操作は、行の操作にせず、外（矢印キーでの手送りなど）へも伝える", () => {
        const { onPlySelect } = renderPanel();
        const onDocumentKeyDown = vi.fn();
        document.addEventListener("keydown", onDocumentKeyDown);

        const toggle = screen.getByRole("button", { name: "1手目の読み筋を開く" });
        fireEvent.keyDown(toggle, { key: "Enter" });
        fireEvent.keyDown(toggle, { key: "ArrowRight" });

        document.removeEventListener("keydown", onDocumentKeyDown);
        // Enter は、ボタン自身の click に任せる（行の「移る」を重ねて呼ばない）。
        expect(onPlySelect).not.toHaveBeenCalled();
        expect(onDocumentKeyDown).toHaveBeenCalledTimes(2);
    });
});
