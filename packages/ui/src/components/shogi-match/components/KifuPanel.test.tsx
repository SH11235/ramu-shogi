import {
    addMove,
    applyMoveWithState,
    createInitialPositionState,
    createKifuTree,
    goToNode,
    type KifuTree,
    setNodeEval,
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
    const ui = (props: { openDetailPly?: number } = {}) => (
        <KifuPanel
            kifMoves={MOVES}
            currentPly={0}
            onPlySelect={onPlySelect}
            positionHistory={[position, position]}
            onMoveDetailSelect={onMoveDetailSelect}
            {...props}
        />
    );
    const { rerender } = render(ui());
    return {
        onPlySelect,
        onMoveDetailSelect,
        position,
        rerenderWith: (props: { openDetailPly?: number }) => rerender(ui(props)),
    };
}

it("棋譜の設定をインライン分岐・変化・分岐の手順に使う", () => {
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
        fireEvent.click(screen.getByTitle("1つの変化を開く"));
        expect(screen.getByText("☗ Bx22+")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: /^変化/ }));
        const branch = screen.getByText("☗ Bx22+");
        fireEvent.click(branch);
        expect(screen.getByText("☖ Sx22")).toBeTruthy();
        expect(screen.getByText("☗ B*55")).toBeTruthy();
    } finally {
        if (previous === null) localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, previous);
    }
});

it.each([true, false])(
    "観戦のみ先手視点の評価値を有利な側で色分けする (%s)",
    (colorByAdvantage) => {
        const base = createKifuTree(createInitialPositionState(), "startpos");
        const add = (tree: KifuTree, usi: string) => {
            const before = tree.nodes.get(tree.currentNodeId)?.positionAfter;
            if (!before) throw new Error("position missing");
            const next = applyMoveWithState(before, usi);
            if (!next.ok) throw new Error(usi);
            return addMove(tree, usi, next.next);
        };
        const opening = add(add(base, "7g7f"), "3c3d");
        const main = add(opening, "2g2f");
        const fork = add(goToNode(main, opening.currentNodeId), "8h2b+");
        const followUp = add(fork, "3a2b");
        const evaluated = setNodeEval(
            // 未正規化の -129 を次の手番に応じて先手視点の +129 にする。
            setNodeEval(followUp, fork.currentNodeId, { scoreCp: -129 }),
            followUp.currentNodeId,
            { scoreCp: 129, normalized: true },
        );
        render(
            <KifuPanel
                kifMoves={MOVES.map((m) => ({ ...m, evalCp: 129 }))}
                currentPly={0}
                showEval
                colorEvalByAdvantage={colorByAdvantage}
                kifuTree={goToNode(evaluated, evaluated.rootId)}
                branchMarkers={new Map([[2, 1]])}
            />,
        );
        const assertPair = () => {
            const values = screen.getAllByText("+129", { exact: true });
            expect(values).toHaveLength(2);
            expect(values.map((v) => v.classList.contains("text-wafuu-shu"))).toEqual([
                true,
                colorByAdvantage,
            ]);
            expect(values[1].classList.contains("text-wafuu-ai")).toBe(!colorByAdvantage);
        };
        assertPair();
        fireEvent.click(screen.getByRole("button", { name: /^変化/ }));
        fireEvent.click(screen.getByText(/角成|2二角/));
        assertPair();
    },
);

it("いまの手のほかの手の数を出し、指し手と本譜・変化の別を見て選べる", () => {
    const add = (tree: KifuTree, usi: string) => {
        const before = tree.nodes.get(tree.currentNodeId)?.positionAfter;
        if (!before) throw new Error("position missing");
        return addMove(tree, usi, applyMoveWithState(before, usi).next);
    };
    const first = add(createKifuTree(createInitialPositionState(), "startpos"), "7g7f");
    const main = add(first, "3c3d");
    const tree = add(goToNode(main, first.currentNodeId), "8c8d");
    const onSwitch = vi.fn();
    const noop = vi.fn();
    render(
        <KifuPanel
            kifMoves={MOVES}
            currentPly={2}
            kifuTree={tree}
            navigation={{
                currentPly: 2,
                totalPly: 2,
                onBack: noop,
                onForward: noop,
                onToStart: noop,
                onToEnd: noop,
                branchInfo: { hasBranches: true, currentIndex: 1, count: 2, onSwitch },
            }}
        />,
    );
    fireEvent.click(screen.getByRole("button", { name: "ほかの手 1" }));
    expect(
        screen
            .getAllByRole("menuitemradio")
            .map((item) => [item.textContent, item.getAttribute("aria-checked")]),
    ).toEqual([
        ["☖3四歩(33)本譜", "false"],
        ["☖8四歩(83)変化", "true"],
    ]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /本譜/ }));
    expect(onSwitch).toHaveBeenCalledWith(0);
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

    it("コピーが拒否されたら設定を案内し、Esc か成功した再試行で案内を消す", async () => {
        const writeText = vi
            .spyOn(navigator.clipboard, "writeText")
            .mockRejectedValueOnce(new Error("denied"))
            .mockRejectedValueOnce(new Error("denied"))
            .mockResolvedValue(undefined);
        try {
            render(<KifuPanel kifMoves={MOVES} currentPly={0} onCopyKif={() => "棋譜本文"} />);
            const button = screen.getByRole("button", { name: "KIF形式でコピー" });
            // 失敗の文は出たときだけ重ねる（場所を先に取らない）。
            expect(screen.queryByText(/棋譜をコピーできませんでした/)).toBeNull();
            fireEvent.click(button);
            expect((await screen.findByRole("alert")).textContent).toMatch(
                /棋譜をコピーできませんでした/,
            );
            fireEvent.keyDown(document.body, { key: "Escape" });
            await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
            fireEvent.click(button);
            await screen.findByRole("alert");
            fireEvent.click(button);
            await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
            expect(writeText).toHaveBeenLastCalledWith("棋譜本文");
            expect(screen.getByRole("status").textContent).toBe("コピーしました");
        } finally {
            writeText.mockRestore();
        }
    });

    it("指し手がまだ無くても、コピーのボタンを押せない状態で同じ場所に置く", () => {
        render(<KifuPanel kifMoves={[]} currentPly={0} onCopyKif={() => ""} />);
        const button = screen.getByRole<HTMLButtonElement>("button", { name: "KIF形式でコピー" });
        expect(button.disabled).toBe(true);
    });

    it("読み込んでいる間は「0/0」と空の案内を出さず、読み込み中と出す", () => {
        const navigation = {
            currentPly: 0,
            totalPly: 0,
            onBack: vi.fn(),
            onForward: vi.fn(),
            onToStart: vi.fn(),
            onToEnd: vi.fn(),
        };
        const { rerender } = render(
            <KifuPanel kifMoves={[]} currentPly={0} navigation={navigation} loading />,
        );
        expect(screen.getByText("棋譜を読み込み中...")).toBeTruthy();
        expect(screen.queryByText("0/0")).toBeNull();
        expect(screen.queryByText("まだ指し手がありません")).toBeNull();
        rerender(<KifuPanel kifMoves={[]} currentPly={0} navigation={navigation} />);
        expect(screen.getByText("0/0")).toBeTruthy();
        expect(screen.getByText("まだ指し手がありません")).toBeTruthy();
    });

    it("評価値を切っても、案内の行を差し込まない", () => {
        render(
            <KifuPanel
                kifMoves={MOVES}
                currentPly={0}
                showEval={false}
                onShowEvalChange={vi.fn()}
            />,
        );
        expect(screen.getAllByRole("option")).toHaveLength(MOVES.length);
        expect(screen.queryByText(/評価値データがあります/)).toBeNull();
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

    it("読み筋を開いている手では、同じボタンが閉じるボタンになり、開閉の状態を伝える", () => {
        const { onPlySelect, onMoveDetailSelect, rerenderWith } = renderPanel();
        const button = (name: string) => screen.getByRole("button", { name });
        expect(button("1手目の読み筋を開く").getAttribute("aria-expanded")).toBe("false");

        rerenderWith({ openDetailPly: 1 });
        expect(button("1手目の読み筋を閉じる").getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(button("1手目の読み筋を閉じる"));
        expect(onMoveDetailSelect).toHaveBeenCalledWith(null, null);
        // 閉じるだけで、見ている手は動かさない。
        expect(onPlySelect).not.toHaveBeenCalled();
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
