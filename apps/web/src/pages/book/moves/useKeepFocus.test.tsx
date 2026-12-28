import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { useKeepFocus } from "./useKeepFocus";

/** ツリーの左の列の手と、次の手の行と、その行の続きのボタン。 */
function Rows({ moves }: { moves: readonly string[] }) {
    return (
        <div ref={useKeepFocus()}>
            <button type="button" data-book-candidate="">
                ほか 2
            </button>
            <h2 tabIndex={-1}>次の手</h2>
            {moves.map((move) => (
                <p key={move} data-book-row="">
                    <button type="button" data-book-candidate="">
                        {move}
                    </button>
                    <button type="button">{move} の続き</button>
                </p>
            ))}
        </div>
    );
}

function setUp() {
    const { rerender } = render(<Rows moves={["2六歩", "7六歩"]} />);
    const button = (name: string) => screen.getByRole("button", { name });
    return {
        show: (...moves: string[]) => rerender(<Rows moves={moves} />),
        focus: (name: string) => act(() => button(name).focus()),
        press: (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key }),
        focused: () => document.activeElement?.textContent,
    };
}

it("キーで選んで行が無くなったら、新しい先頭の手へ、手が無ければ見出しへ移す", () => {
    const { show, focus, press, focused } = setUp();
    focus("7六歩");
    press("Enter");
    show("3四歩", "8四歩");
    expect(focused()).toBe("3四歩");
    press("Enter");
    show();
    expect(focused()).toBe("次の手");
});

it("Tab で離れる途中に描き直しても、フォーカスを引き戻さない", () => {
    const { show, focus, press, focused } = setUp();
    focus("2六歩");
    press("Tab");
    act(() => (document.activeElement as HTMLElement).blur());
    show("2六歩", "7六歩");
    expect(document.activeElement).toBe(document.body);
    focus("2六歩 の続き");
    show("2六歩", "7六歩");
    expect(focused()).toBe("2六歩 の続き");
});

it("マウスで選んで行が無くなったときは、移さない", () => {
    const { show, focus } = setUp();
    fireEvent.pointerDown(screen.getByRole("button", { name: "2六歩" }));
    focus("2六歩");
    show("3四歩");
    expect(document.activeElement).toBe(document.body);
});
