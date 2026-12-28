import { stubHover } from "@shogi/ui/components/book/look-test-support";
import { act, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLookOnWheel } from "./useLookOnWheel";

beforeEach(() => {
    vi.useFakeTimers();
    stubHover();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/** 手の行 2 つ。送った後に、マウスの下に来る物を `under` で決める。 */
function setUp() {
    const onLook = vi.fn();
    const Rows = () => (
        <div data-testid="rows" {...useLookOnWheel(onLook)}>
            {["2g2f", "7g7f"].map((usi) => (
                <div key={usi} data-book-row={usi}>
                    <button type="button" data-book-candidate="">
                        {usi}
                    </button>
                    <button type="button">{usi} の続き</button>
                </div>
            ))}
        </div>
    );
    render(<Rows />);
    const rows = screen.getByTestId("rows");
    const wait = () => act(() => vi.advanceTimersByTime(500));
    return {
        onLook,
        rows,
        wait,
        under(name: string | null) {
            const found = name && screen.getByRole("button", { name });
            vi.spyOn(document, "elementFromPoint").mockReturnValue(found || null);
        },
        /** jsdom の WheelEvent は、修飾キーを受け取らない。 */
        wheel(ctrlKey = false) {
            const event = createEvent.wheel(rows, { deltaY: 40 });
            Object.defineProperty(event, "ctrlKey", { value: ctrlKey });
            fireEvent(rows, event);
        },
    };
}

it("送り終えたときにマウスの下へ来た行の手を、見ていることにする", () => {
    const { onLook, under, wheel, wait } = setUp();
    under("2g2f");
    wheel();
    under("7g7f");
    wheel();
    expect(onLook).not.toHaveBeenCalled();
    wait();
    expect(onLook).toHaveBeenCalledExactlyOnceWith("7g7f");
    // 続きのボタンの上と、行の外では、どの手も見ていない。
    for (const name of ["7g7f の続き", null]) {
        under(name);
        wheel();
        wait();
        expect(onLook).toHaveBeenLastCalledWith(null);
    }
});

it("送った直後に欄を離れたら、離れた後には知らせない", () => {
    const { onLook, rows, under, wheel, wait } = setUp();
    under("2g2f");
    wheel();
    fireEvent.pointerLeave(rows);
    wait();
    expect(onLook).not.toHaveBeenCalled();
});

it("字の大きさを変えるときと、指で使う機械では、何もしない", () => {
    const { onLook, under, wheel, wait } = setUp();
    under("2g2f");
    wheel(true);
    wait();
    expect(onLook).not.toHaveBeenCalled();
    stubHover(false);
    wheel();
    wait();
    expect(onLook).not.toHaveBeenCalled();
});
