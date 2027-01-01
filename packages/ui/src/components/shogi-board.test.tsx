import { fireEvent, render } from "@testing-library/react";
import { Profiler, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardPatternProvider } from "./board-appearance";
import { ShogiBoard, type ShogiBoardCell, type ShogiBoardMoveShadow } from "./shogi-board";

const FILES = ["9", "8", "7", "6", "5", "4", "3", "2", "1"];
const RANKS = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];

const grid: ShogiBoardCell[][] = RANKS.map((rank) =>
    FILES.map((file) => ({
        id: `${file}${rank}`,
        piece: `${file}${rank}` === "5c" ? { owner: "gote", type: "P" } : null,
    })),
);

const shadow: ShogiBoardMoveShadow = {
    piece: { owner: "sente", type: "P" },
    targets: new Set(["5e", "4e"]),
};

it("金・玉・成駒には成り操作を案内しない", () => {
    const cells: ShogiBoardCell[][] = [
        [
            { id: "5a", piece: { owner: "sente", type: "K" } },
            { id: "5b", piece: { owner: "sente", type: "G" } },
            { id: "5c", piece: { owner: "sente", type: "P", promoted: true } },
            { id: "5d", piece: { owner: "sente", type: "P" } },
        ],
    ];
    const { container } = render(<ShogiBoard grid={cells} onSelect={vi.fn()} />);
    for (const id of ["5a", "5b", "5c"]) {
        expect(square(container, id).getAttribute("aria-label")).not.toContain("Shift");
    }
    expect(square(container, "5d").getAttribute("aria-label")).toContain("Shift");
});

const square = (container: HTMLElement, id: string): HTMLElement => {
    const el = container.querySelector<HTMLElement>(`[data-square="${id}"]`);
    if (!el) throw new Error(`square ${id} not found`);
    return el;
};
const moveTargets = (container: HTMLElement): string[] =>
    [...container.querySelectorAll<HTMLElement>("[data-move-target]")]
        .map((el) => {
            const id =
                el.parentElement?.querySelector<HTMLElement>("[data-square]")?.dataset.square;
            return `${id}:${el.dataset.moveTarget}`;
        })
        .sort();
const shadowSquares = (container: HTMLElement): string[] =>
    [...container.querySelectorAll<HTMLElement>("[data-move-shadow]")]
        .map((el) => el.dataset.square ?? "")
        .sort();

it("矢印で盤の表示順に移動し、次のTabでは盤を出られる", () => {
    const rotated = [...grid].reverse().map((row) => [...row].reverse());
    const onSelect = vi.fn();
    const { container } = render(<ShogiBoard grid={rotated} flipBoard onSelect={onSelect} />);
    const corner = square(container, "1i");
    expect(corner.tabIndex).toBe(0);
    fireEvent.keyDown(corner, { key: "ArrowRight" });
    const next = square(container, "2i");
    expect(document.activeElement).toBe(next);
    expect(corner.tabIndex).toBe(-1);
    expect(next.tabIndex).toBe(0);
    fireEvent.keyDown(next, { key: "ArrowUp" });
    expect(document.activeElement).toBe(next);
    fireEvent.keyDown(next, { key: "ArrowDown" });
    expect(document.activeElement).toBe(square(container, "2h"));
    expect(container.querySelectorAll("[data-square][tabindex='0']")).toHaveLength(1);
    expect(onSelect).not.toHaveBeenCalled();
});

it("局面を並べている間は、駒の名前に成り操作を案内しない", () => {
    const label = (isEditing: boolean) => {
        const { container, unmount } = render(
            <ShogiBoard
                grid={grid}
                onSelect={vi.fn()}
                onPiecePointerDown={vi.fn()}
                isEditing={isEditing}
            />,
        );
        const text = square(container, "5c").getAttribute("aria-label");
        unmount();
        return text;
    };
    expect(label(true)).not.toContain("Shift");
    // 駒を引いて動かせるだけの盤（対局中）では、案内を残す。
    expect(label(false)).toContain("Shift");
});

describe("arrowKeys が keyboardOnly の盤", () => {
    const press = (element: HTMLElement) => {
        fireEvent.pointerDown(element, { pointerType: "mouse" });
        element.focus();
    };
    // 棋譜の手送りは document で矢印を受ける。
    const onArrow = vi.fn();
    const countArrows = ({ key }: KeyboardEvent) => {
        if (key.startsWith("Arrow")) onArrow(key);
    };
    beforeEach(() => {
        onArrow.mockClear();
        document.addEventListener("keydown", countArrows);
    });
    afterEach(() => {
        document.removeEventListener("keydown", countArrows);
    });
    const props = { grid, onSelect: vi.fn(), arrowKeys: "keyboardOnly" } as const;
    const promotion = {
        selectedSquare: "5c",
        promotionSquare: "5d",
        onPromotionChoice: vi.fn(),
    };

    it("マスを押した後の矢印は、盤の中を移らずに外へ渡す", () => {
        const { container } = render(<ShogiBoard {...props} />);
        press(square(container, "7g"));
        expect(fireEvent.keyDown(square(container, "7g"), { key: "ArrowLeft" })).toBe(true);
        expect(document.activeElement).toBe(square(container, "7g"));
        expect(onArrow).toHaveBeenCalledWith("ArrowLeft");
    });

    it.each(["Enter", " "])("押した後でも %j を打てば、矢印で隣のマスへ移る", (key) => {
        const { container } = render(<ShogiBoard {...props} />);
        press(square(container, "7g"));
        fireEvent.keyDown(square(container, "7g"), { key });
        fireEvent.keyDown(square(container, "7g"), { key: "ArrowLeft" });
        expect(document.activeElement).toBe(square(container, "8g"));
        expect(onArrow).not.toHaveBeenCalled();
    });

    it("盤の外へ出てからキーで戻ると、矢印で隣のマスへ移る", () => {
        const { container, getByRole } = render(
            <>
                <ShogiBoard {...props} />
                <button type="button">次へ</button>
            </>,
        );
        press(square(container, "7g"));
        getByRole("button", { name: "次へ" }).focus();
        square(container, "7g").focus();
        fireEvent.keyDown(square(container, "7g"), { key: "ArrowLeft" });
        expect(document.activeElement).toBe(square(container, "8g"));
        expect(onArrow).not.toHaveBeenCalled();
    });

    it("成・不成を選んでいる間の矢印は、外へ渡さない", () => {
        const { container } = render(<ShogiBoard {...props} {...promotion} />);
        press(square(container, "7g"));
        fireEvent.keyDown(square(container, "7g"), { key: "ArrowLeft" });
        expect(onArrow).not.toHaveBeenCalled();
    });

    it("成・不成を押して決めた後の矢印は、外へ渡す", () => {
        const { container, rerender } = render(<ShogiBoard {...props} />);
        press(square(container, "5d"));
        rerender(<ShogiBoard {...props} {...promotion} />);
        const promote = container.querySelector<HTMLElement>('[role="dialog"] button');
        if (!promote) throw new Error("成る のボタンがありません");
        press(promote);
        fireEvent.click(promote);
        rerender(<ShogiBoard {...props} />);
        expect(document.activeElement).toBe(square(container, "5d"));
        fireEvent.keyDown(square(container, "5d"), { key: "ArrowLeft" });
        expect(onArrow).toHaveBeenCalledWith("ArrowLeft");
    });

    it.each(["Enter", " "])("成・不成を %j で決めた後の矢印は、隣のマスへ移る", (key) => {
        const { container, getByRole, rerender } = render(<ShogiBoard {...props} />);
        press(square(container, "5d"));
        rerender(<ShogiBoard {...props} {...promotion} />);
        fireEvent.keyDown(getByRole("button", { name: "成らない" }), { key });
        rerender(<ShogiBoard {...props} />);
        expect(document.activeElement).toBe(square(container, "5d"));
        fireEvent.keyDown(square(container, "5d"), { key: "ArrowLeft" });
        expect(document.activeElement).toBe(square(container, "6d"));
        expect(onArrow).not.toHaveBeenCalled();
    });

    it("行き先をキーで決めても、成・不成を押して決めた後の矢印は外へ渡す", () => {
        const { container, getByRole, rerender } = render(<ShogiBoard {...props} />);
        fireEvent.keyDown(square(container, "5d"), { key: "Enter" });
        rerender(<ShogiBoard {...props} {...promotion} />);
        const promote = getByRole("button", { name: "成る" });
        press(promote);
        fireEvent.click(promote);
        rerender(<ShogiBoard {...props} />);
        fireEvent.keyDown(square(container, "5d"), { key: "ArrowLeft" });
        expect(onArrow).toHaveBeenCalledWith("ArrowLeft");
    });
});

it("西洋式の読み上げ座標にしても内部のマスとキーボード操作を維持する", () => {
    const onSelect = vi.fn();
    const { container } = render(
        <ShogiBoard grid={grid} moveNotation="western" showBoardLabels onSelect={onSelect} />,
    );
    expect(square(container, "5c").getAttribute("aria-label")).toContain("53");
    expect(square(container, "7f").getAttribute("aria-label")).toContain("76");
    fireEvent.keyDown(square(container, "9a"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(square(container, "8a"));
    fireEvent.click(square(container, "7f"));
    expect(onSelect.mock.calls[0][0]).toBe("7f");
});

it("移動先の Escape は着手せず選択を取り消す", () => {
    const onSelect = vi.fn();
    const onCancelSelection = vi.fn();
    const { container } = render(
        <ShogiBoard
            grid={grid}
            selectedSquare="5c"
            onSelect={onSelect}
            onCancelSelection={onCancelSelection}
        />,
    );
    fireEvent.keyDown(square(container, "5d"), { key: "Escape" });
    expect(onCancelSelection).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalled();
});

it.each(["成る", "成らない"])(
    "「%s」で Escape を押すと着手せずフォーカスが元のマスに戻る",
    (name) => {
        const cancel = vi.fn();
        const choose = vi.fn();
        const view = render(
            <ShogiBoard
                grid={grid}
                selectedSquare="5c"
                promotionSquare="5d"
                onCancelSelection={cancel}
                onPromotionChoice={choose}
            />,
        );
        const choice = view.getByRole("button", { name });
        choice.focus();
        fireEvent.keyDown(choice, { key: "Escape" });
        expect(choose).not.toHaveBeenCalled();
        expect(cancel).toHaveBeenCalledOnce();
        expect(document.activeElement).toBe(square(view.container, "5c"));
    },
);

it.each([
    ["成る", "Enter", true],
    ["成らない", " ", false],
] as const)("%sをキーで確定すると移動先の升にフォーカスが残る", (name, key, promote) => {
    const choose = vi.fn();
    const view = render(<ShogiBoard grid={grid} promotionSquare="5d" onPromotionChoice={choose} />);
    const choice = view.getByRole("button", { name });
    choice.focus();
    fireEvent.keyDown(choice, { key });
    expect(choose).toHaveBeenCalledWith(promote);
    expect(document.activeElement).toBe(square(view.container, "5d"));
});

it("成り選択を開くと「成る」にフォーカスし、押しっぱなしの Enter では決めない", () => {
    const choose = vi.fn();
    const view = render(<ShogiBoard grid={grid} promotionSquare="5d" onPromotionChoice={choose} />);
    const promote = view.getByRole("button", { name: "成る" });
    expect(document.activeElement).toBe(promote);
    fireEvent.keyDown(promote, { key: "Enter", repeat: true });
    expect(choose).not.toHaveBeenCalled();

    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    fireEvent.keyDown(promote, { key: "ArrowRight" });
    const decline = view.getByRole("button", { name: "成らない" });
    expect(document.activeElement).toBe(decline);
    fireEvent.keyDown(decline, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(promote);
    fireEvent.keyDown(promote, { key: "End" });
    document.removeEventListener("keydown", outer);
    expect(outer).not.toHaveBeenCalled();

    fireEvent.click(decline);
    expect(choose).toHaveBeenCalledExactlyOnceWith(false);
    expect(document.activeElement).toBe(square(view.container, "5d"));
});

it("対局盤の移動先で Escape を押すと成り選択中だけ元のマスで取り消す", () => {
    const select = vi.fn();
    const board = (promotionSquare: string | null) => (
        <ShogiBoard
            grid={grid}
            selectedSquare="5c"
            onSelect={select}
            promotionSquare={promotionSquare}
        />
    );
    const view = render(board(null));
    fireEvent.keyDown(square(view.container, "5d"), { key: "Escape" });
    expect(select).not.toHaveBeenCalled();
    view.rerender(board("5d"));
    fireEvent.keyDown(square(view.container, "5d"), { key: "Escape" });
    expect(select.mock.calls).toEqual([["5c", false]]);
});

it("選んだマスには、マウスを乗せたときの細い枠を重ねない", () => {
    const { container } = render(<ShogiBoard grid={grid} selectedSquare="5c" onSelect={vi.fn()} />);
    expect(square(container, "5c").className).not.toContain("hover:ring-shogi-border");
    expect(square(container, "5d").className).toContain("hover:ring-shogi-border");
});

describe("ShogiBoard の駒の影", () => {
    it("影の指定が無い盤（閲覧専用など）には、影のマスも画像の変数も無い", () => {
        const { container } = render(<ShogiBoard grid={grid} />);
        expect(shadowSquares(container)).toEqual([]);
        expect(container.innerHTML).not.toContain("--shogi-move-shadow-image");
        expect(container.innerHTML).not.toContain("after:");
    });

    it("行き先のマスだけに印を付け、選んでいる駒の画像を盤のルートに 1 つ渡す", () => {
        const { container } = render(<ShogiBoard grid={grid} moveShadow={shadow} />);
        expect(shadowSquares(container)).toEqual(["4e", "5e"]);
        const root = container.firstElementChild as HTMLElement;
        expect(root.style.getPropertyValue("--shogi-move-shadow-image")).toBe(
            'url("/pieces/black_pawn.webp")',
        );
        // 影は :hover のときだけ見せる。ホバーできる端末に限る
        const cls = square(container, "5e").className;
        expect(cls).toContain("after:opacity-0");
        expect(cls).toContain("[@media(hover:hover)]:hover:after:opacity-45");
        expect(square(container, "5d").className).not.toContain("after:");
    });

    it("駒の向きは盤上の駒と同じ規則（相手側の駒は逆さ）", () => {
        const upsideDown = (ui: ReactElement): boolean => {
            const { container, unmount } = render(ui);
            const root = container.firstElementChild as HTMLElement;
            const result = root.style
                .getPropertyValue("--shogi-move-shadow-image")
                .includes("/white_pawn.webp");
            unmount();
            return result;
        };
        const gote: ShogiBoardMoveShadow = { ...shadow, piece: { owner: "gote", type: "P" } };
        expect(upsideDown(<ShogiBoard grid={grid} moveShadow={shadow} />)).toBe(false);
        expect(upsideDown(<ShogiBoard grid={grid} moveShadow={gote} />)).toBe(true);
        expect(upsideDown(<ShogiBoard grid={grid} moveShadow={shadow} flipBoard />)).toBe(true);
        expect(upsideDown(<ShogiBoard grid={grid} moveShadow={gote} flipBoard />)).toBe(false);
    });

    it("成り選択が出ている間は影も行き先の印も出さない", () => {
        const { container } = render(
            <ShogiBoard grid={grid} moveShadow={shadow} promotionSquare="5e" />,
        );
        expect(shadowSquares(container)).toEqual([]);
        expect(moveTargets(container)).toEqual([]);
    });

    it("行き先のすべてのマスに、マウスを乗せなくても印を出す（駒のあるマスは取れる印）", () => {
        const withCapture: ShogiBoardMoveShadow = {
            ...shadow,
            targets: new Set(["5e", "4e", "5c"]),
        };
        const { container } = render(<ShogiBoard grid={grid} moveShadow={withCapture} />);
        expect(moveTargets(container)).toEqual(["4e:empty", "5c:capture", "5e:empty"]);
    });

    it("取り返す手の行き先（直前の手の移動先）の四隅は墨で描く", () => {
        const recapture: ShogiBoardMoveShadow = { ...shadow, targets: new Set(["5c", "4e"]) };
        const { container } = render(
            <ShogiBoard grid={grid} moveShadow={recapture} lastMove={{ from: "5d", to: "5c" }} />,
        );
        const corners = (id: string) =>
            square(container, id).parentElement?.querySelector("[data-move-target] > span")
                ?.className ?? "";
        expect(corners("5c")).toContain("border-wafuu-sumi/80");
        expect(corners("4e")).not.toContain("border-wafuu-sumi");
    });

    it("行き先の印を切っても、マウスを乗せたときの影は残す", () => {
        const { container } = render(
            <ShogiBoard grid={grid} moveShadow={shadow} showMoveTargets={false} />,
        );
        expect(moveTargets(container)).toEqual([]);
        expect(shadowSquares(container)).toEqual(["4e", "5e"]);
    });

    it("影を出している間にマウスを動かしても、React の再描画は起きない", () => {
        let commits = 0;
        const { container } = render(
            <Profiler
                id="board"
                onRender={() => {
                    commits += 1;
                }}
            >
                <ShogiBoard grid={grid} moveShadow={shadow} onSelect={() => {}} />
            </Profiler>,
        );
        expect(commits).toBe(1);

        for (const row of grid) {
            for (const cell of row) {
                const el = square(container, cell.id);
                fireEvent.pointerEnter(el);
                fireEvent.pointerMove(el, { clientX: 10, clientY: 10 });
                fireEvent.mouseEnter(el);
                fireEvent.mouseOver(el);
                fireEvent.mouseMove(el, { clientX: 12, clientY: 12 });
                fireEvent.mouseOut(el);
                fireEvent.mouseLeave(el);
                fireEvent.pointerLeave(el);
            }
        }
        expect(commits).toBe(1);
    });
});

describe("ShogiBoard の盤の模様", () => {
    const darkCellCount = (container: HTMLElement): number =>
        container.querySelectorAll(".bg-shogi-cell-dark").length;

    it("既定は無地で、濃いマスが無い", () => {
        const { container } = render(<ShogiBoard grid={grid} />);
        expect(darkCellCount(container)).toBe(0);
    });

    it("Provider で市松を渡すと、濃いマスが交互に入る", () => {
        const { container } = render(
            <BoardPatternProvider pattern="checkered">
                <ShogiBoard grid={grid} />
            </BoardPatternProvider>,
        );
        expect(darkCellCount(container)).toBe(40);
    });

    it("prop で渡した模様を Provider より優先する", () => {
        const { container } = render(
            <BoardPatternProvider pattern="checkered">
                <ShogiBoard grid={grid} pattern="plain" />
            </BoardPatternProvider>,
        );
        expect(darkCellCount(container)).toBe(0);
    });
});

it("盤面が同じでも選択と成りの操作は最新のハンドラに渡す", () => {
    const old = vi.fn();
    const select = vi.fn();
    const promote = vi.fn();
    const { container, rerender } = render(
        <ShogiBoard grid={grid} onSelect={old} onPieceTogglePromote={old} />,
    );
    rerender(<ShogiBoard grid={grid} onSelect={select} onPieceTogglePromote={promote} />);
    fireEvent.click(square(container, "5c"), { shiftKey: true });
    fireEvent.doubleClick(square(container, "5c"));
    expect(old).not.toHaveBeenCalled();
    expect(select).toHaveBeenCalledWith("5c", true);
    expect(promote).toHaveBeenCalledWith(
        "5c",
        expect.objectContaining({ type: "P", owner: "gote" }),
        expect.anything(),
    );
});
