import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { fireEvent, render } from "@testing-library/react";
import { type ComponentProps, Profiler, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardPatternProvider } from "./board-appearance";
import { ShogiBoard, type ShogiBoardCell, type ShogiBoardMoveShadow } from "./shogi-board";
import { MobileBoardSection } from "./shogi-match/components/MobileBoardSection";
import { PCBoardContent } from "./shogi-match/components/PCBoardContent";
import { DEFAULT_DISPLAY_SETTINGS } from "./shogi-match/types";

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
    const { container, rerender } = render(
        <ShogiBoard grid={cells} onSelect={vi.fn()} shiftPromotes />,
    );
    for (const id of ["5a", "5b", "5c"]) {
        expect(nameOf(container, id)).not.toContain("Shift");
    }
    expect(nameOf(container, "5d")).toContain("Shift");
    rerender(<ShogiBoard grid={cells} onSelect={vi.fn()} />);
    expect(nameOf(container, "5d")).toBe("5四 先手の歩");
});

it.each([
    ["PC", PCBoardContent],
    ["スマートフォン", MobileBoardSection],
])("%s の配置で、駒を動かせない盤と編集中の盤では、Shift の操作を案内しない", (_, Board) => {
    const hand = { hand: {}, isActive: false, isAI: false };
    const props = {
        grid,
        flipBoard: false,
        selection: null,
        promotionSelection: null,
        displaySettings: DEFAULT_DISPLAY_SETTINGS,
        isEditModeActive: false,
        isMatchRunning: true,
        hideEmptyHandPieces: true,
        editFromSquare: null,
        candidateNote: null,
        onPromotionChoice: vi.fn(),
        onHandSelect: vi.fn(),
        topHand: { ...hand, owner: "gote" },
        bottomHand: { ...hand, owner: "sente" },
        boardSectionRef: { current: null },
        isDraggingPiece: false,
    } as unknown as ComponentProps<typeof PCBoardContent> &
        ComponentProps<typeof MobileBoardSection>;
    const { container, rerender } = render(<Board {...props} onSquareSelect={vi.fn()} />);
    expect(nameOf(container, "5c")).toContain("Shift");
    rerender(<Board {...props} onSquareSelect={vi.fn()} isEditModeActive />);
    expect(nameOf(container, "5c")).toBe("5三 後手の歩");
    rerender(<Board {...props} onSquareSelect={undefined} />);
    expect(nameOf(container, "5c")).toBe("5三 後手の歩");
});

describe("升の読み上げの座標", () => {
    afterEach(() => installSourceTranslatorForTests());

    it("棋譜の表記にそろえる", () => {
        const { container, rerender } = render(<ShogiBoard grid={grid} />);
        expect(nameOf(container, "5c")).toBe("5三 後手の歩");
        expect(nameOf(container, "7f")).toBe("7六 空マス");
        rerender(<ShogiBoard grid={grid} moveNotation="western" />);
        expect(nameOf(container, "7f")).toBe("76 空マス");
    });

    it("英語の画面では、棋譜を日本語の表記にしていても数字で読む", async () => {
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        const { container } = render(<ShogiBoard grid={grid} moveNotation="japanese" />);
        expect(nameOf(container, "7f")).toBe("76 empty square");
    });

    it("中国語の画面では、盤の外の段と同じ漢数字で読む", async () => {
        setActiveTranslator(createTranslator("zh-CN", await loadCatalog("zh-CN")));
        const { container } = render(<ShogiBoard grid={grid} />);
        expect(nameOf(container, "7f")).toBe("7六 空位");
    });
});

const square = (container: HTMLElement, id: string): HTMLElement => {
    const el = container.querySelector<HTMLElement>(`[data-square="${id}"]`);
    if (!el) throw new Error(`square ${id} not found`);
    return el;
};
const nameOf = (container: HTMLElement, id: string) =>
    square(container, id).getAttribute("aria-label");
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
