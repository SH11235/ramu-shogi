import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HandPiecesDisplay } from "./HandPiecesDisplay";

vi.stubGlobal(
    "ResizeObserver",
    class {
        observe() {}
        unobserve() {}
        disconnect() {}
    },
);

describe("HandPiecesDisplay", () => {
    const defaultHand = {
        R: 0,
        B: 0,
        G: 0,
        S: 0,
        N: 0,
        L: 0,
        P: 0,
    };

    const mockHandSelect = vi.fn();

    /**
     * 実際の駒表示エリアのみをクエリするヘルパー
     * （レイアウト維持用の不可視プレースホルダーを除外）
     */
    const getActualPiecesContainer = () => screen.getByTestId("hand-pieces-actual");

    describe("レイアウトロジック", () => {
        it("対局前は count=0 でも全駒種を表示する", () => {
            render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={defaultHand}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                    size="normal"
                    isMatchRunning={false}
                />,
            );

            const container = getActualPiecesContainer();
            // 対局前は全7種類の駒が表示される（画像のalt属性で確認）
            expect(within(container).getByAltText("先手の飛")).toBeDefined();
            expect(within(container).getByAltText("先手の角")).toBeDefined();
            expect(within(container).getByAltText("先手の金")).toBeDefined();
            expect(within(container).getByAltText("先手の銀")).toBeDefined();
            expect(within(container).getByAltText("先手の桂")).toBeDefined();
            expect(within(container).getByAltText("先手の香")).toBeDefined();
            expect(within(container).getByAltText("先手の歩")).toBeDefined();
        });

        it("対局中は count=0 の駒は表示しない（normal サイズ）", () => {
            render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={{ ...defaultHand, P: 3, G: 1 }}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                    size="normal"
                    isMatchRunning={true}
                />,
            );

            const container = getActualPiecesContainer();
            // 持っている駒のみ表示
            expect(within(container).getByAltText("先手の金")).toBeDefined();
            expect(within(container).getByAltText("先手の歩")).toBeDefined();

            // 持っていない駒は表示されない
            expect(within(container).queryByAltText("先手の飛")).toBeNull();
            expect(within(container).queryByAltText("先手の角")).toBeNull();
            expect(within(container).queryByAltText("先手の銀")).toBeNull();
            expect(within(container).queryByAltText("先手の桂")).toBeNull();
            expect(within(container).queryByAltText("先手の香")).toBeNull();
        });

        it("対局中は count=0 の駒は表示しない（compact サイズ）", () => {
            render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={{ ...defaultHand, P: 3, G: 1 }}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                    size="compact"
                    isMatchRunning={true}
                />,
            );

            const container = getActualPiecesContainer();
            // 持っている駒のみ表示
            expect(within(container).getByAltText("先手の金")).toBeDefined();
            expect(within(container).getByAltText("先手の歩")).toBeDefined();

            // 持っていない駒は表示されない
            expect(within(container).queryByAltText("先手の飛")).toBeNull();
            expect(within(container).queryByAltText("先手の角")).toBeNull();
            expect(within(container).queryByAltText("先手の銀")).toBeNull();
            expect(within(container).queryByAltText("先手の桂")).toBeNull();
            expect(within(container).queryByAltText("先手の香")).toBeNull();
        });

        it("medium サイズでも count=0 の駒は表示しない（対局中）", () => {
            render(
                <HandPiecesDisplay
                    owner="gote"
                    hand={{ ...defaultHand, R: 1 }}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                    size="medium"
                    isMatchRunning={true}
                />,
            );

            const container = getActualPiecesContainer();
            // 持っている飛車のみ表示
            expect(within(container).getByAltText("後手の飛")).toBeDefined();

            // 他は表示されない
            expect(within(container).queryByAltText("後手の角")).toBeNull();
            expect(within(container).queryByAltText("後手の金")).toBeNull();
        });

        it("compact サイズでも編集モードでは全駒種を表示する", () => {
            render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={defaultHand}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                    size="compact"
                    isEditMode={true}
                />,
            );

            const container = getActualPiecesContainer();
            // 編集モードでは全7種類の駒が表示される
            expect(within(container).getByAltText("先手の飛")).toBeDefined();
            expect(within(container).getByAltText("先手の角")).toBeDefined();
            expect(within(container).getByAltText("先手の金")).toBeDefined();
            expect(within(container).getByAltText("先手の銀")).toBeDefined();
            expect(within(container).getByAltText("先手の桂")).toBeDefined();
            expect(within(container).getByAltText("先手の香")).toBeDefined();
            expect(within(container).getByAltText("先手の歩")).toBeDefined();
        });
    });

    describe("プレイヤーマーカー", () => {
        it("高さを取らない空の段は、印を出す指定のときだけ先後の印を出す", () => {
            const props = {
                owner: "sente" as const,
                hand: defaultHand,
                size: "medium" as const,
                hideEmptyPieces: true,
                frame: "outline" as const,
            };
            const { rerender } = render(<HandPiecesDisplay {...props} />);
            expect(screen.queryByText("☗")).toBeNull();
            rerender(<HandPiecesDisplay {...props} markEmptyRow />);
            expect(screen.getByText("☗")).toBeDefined();
        });

        it("先手の場合は ☗ マーカーを表示", () => {
            render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={defaultHand}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                />,
            );

            expect(screen.getByText("☗")).toBeDefined();
        });

        it("後手の場合は ☖ マーカーを表示", () => {
            render(
                <HandPiecesDisplay
                    owner="gote"
                    hand={defaultHand}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                />,
            );

            expect(screen.getByText("☖")).toBeDefined();
        });
    });

    describe("編集中の枚数の増減", () => {
        const renderEditing = (count: number, remaining: number) => {
            const onIncrement = vi.fn();
            const onDecrement = vi.fn();
            render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={{ ...defaultHand, P: count }}
                    size="medium"
                    isEditMode={true}
                    onIncrement={onIncrement}
                    onDecrement={onDecrement}
                    getBoxRemaining={() => remaining}
                />,
            );
            return { onIncrement, onDecrement };
        };
        const adjuster = (action: string) =>
            screen.getByRole<HTMLButtonElement>("button", { name: `先手の歩を${action}` });

        it("駒を押すと増減のボタンと駒箱の残りが出て、続けて押しても閉じない", () => {
            const { onIncrement, onDecrement } = renderEditing(2, 7);
            expect(screen.queryByRole("button", { name: /増やす|減らす/ })).toBeNull();

            fireEvent.click(screen.getByRole("button", { name: "先手の歩 2枚" }));
            const dialog = screen.getByRole("dialog", { name: "先手の歩 2枚" });
            expect(dialog.textContent).toContain("残り 7");
            fireEvent.click(adjuster("増やす"));
            fireEvent.click(adjuster("増やす"));
            fireEvent.click(adjuster("減らす"));

            expect(onIncrement.mock.calls).toEqual([["P"], ["P"]]);
            expect(onDecrement).toHaveBeenCalledExactlyOnceWith("P");
            fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
            expect(screen.queryByRole("dialog")).toBeNull();
        });

        it("駒箱に残りが無ければ増やせず、持っていなければ減らせない", () => {
            renderEditing(0, 0);
            fireEvent.click(screen.getByRole("button", { name: "先手の歩 0枚" }));
            expect(adjuster("増やす").disabled).toBe(true);
            expect(adjuster("減らす").disabled).toBe(true);
        });
    });
});

describe("HandPiecesDisplay: 選択の枠", () => {
    const hand = { R: 0, B: 0, G: 1, S: 0, N: 0, L: 0, P: 2 };
    const renderHand = (owner: "sente" | "gote", isActive: boolean) =>
        render(
            <HandPiecesDisplay
                owner={owner}
                hand={hand}
                selectedPiece="P"
                isActive={isActive}
                onHandSelect={vi.fn()}
                size="normal"
                isMatchRunning={true}
            />,
        );
    const pieceButton = (alt: string) => {
        const button = within(screen.getByTestId("hand-pieces-actual"))
            .getByAltText(alt)
            .closest("button");
        if (!button) throw new Error(`${alt} のボタンが無い`);
        return button;
    };

    it("手番側の駒台では、選んでいる駒に枠を出す", () => {
        renderHand("sente", true);
        expect(pieceButton("先手の歩").className).toContain("border-wafuu-shu");
        // 選んでいない駒には出さない
        expect(pieceButton("先手の金").className).not.toContain("border-wafuu-shu");
    });

    it("手番でない側の駒台では、同じ種類の駒を選択として渡されても枠を出さない", () => {
        renderHand("gote", false);
        expect(pieceButton("後手の歩").className).not.toContain("border-wafuu-shu");
        expect(pieceButton("後手の歩").className).toContain("border-transparent");
    });

    it("選べる持ち駒は選択と解除を押下状態として伝える", () => {
        const props = {
            owner: "sente",
            hand,
            isActive: true,
            onHandSelect: vi.fn(),
            size: "medium",
            isMatchRunning: true,
        } as const;
        const name = /^先手の歩 /;
        const { rerender } = render(<HandPiecesDisplay {...props} />);
        const button = screen.getByRole("button", { name, pressed: false });

        rerender(<HandPiecesDisplay {...props} selectedPiece="P" />);
        expect(screen.getByRole("button", { name, pressed: true })).toBe(button);

        rerender(<HandPiecesDisplay {...props} selectedPiece={null} />);
        expect(screen.getByRole("button", { name, pressed: false })).toBe(button);
    });

    it.each([
        { isActive: false, onHandSelect: vi.fn() },
        { isActive: true, onHandSelect: undefined },
        { isActive: true, onHandSelect: vi.fn(), isEditMode: true },
    ])("選択操作ではない持ち駒に押下状態を付けない (%j)", (controlProps) => {
        render(
            <HandPiecesDisplay
                owner="sente"
                hand={hand}
                size="medium"
                isMatchRunning
                selectedPiece="P"
                {...controlProps}
            />,
        );

        expect(
            screen.getByRole("button", { name: /^先手の歩 / }).hasAttribute("aria-pressed"),
        ).toBe(false);
    });

    describe("個数の札", () => {
        const defaultHand = { R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 };
        const hand = { ...defaultHand, P: 3, G: 1 };
        const mockHandSelect = vi.fn();
        const getActualPiecesContainer = () => screen.getByTestId("hand-pieces-actual");

        it("対局中は 2 枚以上だけ札を出し、1 枚は出さない。読み上げの名前には常に枚数を入れる", () => {
            render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={hand}
                    selectedPiece={null}
                    isActive={true}
                    onHandSelect={mockHandSelect}
                    size="medium"
                    isMatchRunning={true}
                />,
            );
            const container = getActualPiecesContainer();
            const pawn = within(container).getByRole("button", { name: "先手の歩 3枚" });
            const gold = within(container).getByRole("button", { name: "先手の金 1枚" });
            expect(pawn.textContent).toContain("3");
            expect(gold.textContent).not.toContain("1");
        });

        it("持っていない駒も並べる画面では、0 と 1 を見分けられるよう 1 枚でも札を出す", () => {
            render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={hand}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                    size="medium"
                    hideEmptyPieces={false}
                />,
            );
            const container = getActualPiecesContainer();
            expect(
                within(container).getByRole("button", { name: "先手の金 1枚" }).textContent,
            ).toContain("1");
            expect(
                within(container).getByRole("button", { name: "先手の飛 0枚" }).textContent,
            ).toContain("0");
        });

        it("編集中は 0 枚でも札を出す", () => {
            render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={defaultHand}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                    size="medium"
                    isEditMode={true}
                />,
            );
            const container = getActualPiecesContainer();
            expect(
                within(container).getByRole("button", { name: "先手の歩 0枚" }).textContent,
            ).toContain("0");
        });

        it("縦の駒台は空でも場所を取り、下寄せの指定では先後の印を一番下に固定して駒をその上に積む", () => {
            const { container } = render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={defaultHand}
                    selectedPiece={null}
                    isActive={false}
                    onHandSelect={mockHandSelect}
                    size="medium"
                    isMatchRunning={true}
                    vertical={true}
                    verticalAlign="end"
                />,
            );
            const frame = container.firstElementChild;
            expect(frame).not.toBeNull();
            // 下から並べる（先頭の子 = 先後の印が一番下に来て、駒が増えても動かない）。
            expect(frame?.className).toContain("flex-col-reverse");
            expect(frame?.firstElementChild?.querySelector("[data-zone], img, button")).toBeNull();
        });
    });

    describe("枠と段の高さ", () => {
        const emptyHand = { R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 };

        it("高さを取る指定では、持ち駒が無くても段を残す", () => {
            const { container } = render(
                <HandPiecesDisplay
                    owner="sente"
                    hand={emptyHand}
                    size="medium"
                    hideEmptyPieces
                    reserveHeight
                />,
            );
            const row = container.firstElementChild;
            expect(row).not.toBeNull();
            expect(row?.className).not.toContain("border-dashed");
            expect(row?.querySelector("img")).toBeNull();
        });

        it.each(["muted", "outline"] as const)(
            "空の段も先後の印を残し、%s の駒台に枠も面も付けない",
            (frame) => {
                const { container } = render(
                    <HandPiecesDisplay
                        owner="sente"
                        hand={emptyHand}
                        size="medium"
                        hideEmptyPieces
                        reserveHeight
                        frame={frame}
                    />,
                );
                const row = container.firstElementChild;
                expect(row?.textContent).toContain("☗");
                expect(row?.className).toContain("border-transparent");
                expect(row?.className).not.toContain("border-border");
                expect(row?.className).not.toContain("bg-");
            },
        );

        it.each(["muted", "outline"] as const)(
            "持ち駒のある %s の駒台にも枠も面も付けない",
            (frame) => {
                const { container } = render(
                    <HandPiecesDisplay
                        owner="sente"
                        hand={{ ...emptyHand, P: 1 }}
                        size="medium"
                        hideEmptyPieces
                        frame={frame}
                    />,
                );
                const row = container.firstElementChild;
                expect(row?.className).toContain("border-transparent");
                expect(row?.className).not.toContain("border-border");
                expect(row?.className).not.toContain("bg-");
            },
        );

        it("選ぶ手段を渡さなければ見るだけになる", () => {
            render(<HandPiecesDisplay owner="sente" hand={{ ...emptyHand, P: 2 }} />);
            expect(screen.getByRole("button", { name: "先手の歩 2枚" })).toHaveProperty(
                "disabled",
                true,
            );
        });
    });
});
