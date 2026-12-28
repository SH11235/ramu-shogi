import { act, createEvent, fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useRepeatGuard } from "./useRepeatGuard";

/** 押すたびに中身の替わる行。`press` を持たないボタンは、手を選ばない。 */
function setUp() {
    const pressed = vi.fn();
    const Rows = () => (
        <div onClickCapture={useRepeatGuard()}>
            {["follow", "other", "none"].map((press) => (
                <button
                    key={press}
                    type="button"
                    data-press={press === "none" ? undefined : press}
                    onClick={() => pressed(press)}
                >
                    {press}
                </button>
            ))}
        </div>
    );
    const { getByRole } = render(<Rows />);
    let now = 1000;
    const press = (name: string, { after = 200, x = 10, detail = 1 } = {}) => {
        const button = getByRole("button", { name });
        const event = createEvent.click(button, { clientX: x, clientY: 10, detail });
        now += after;
        Object.defineProperty(event, "timeStamp", { value: now });
        act(() => void fireEvent(button, event));
    };
    return { press, times: () => pressed.mock.calls.length };
}

it("1 位と通ってきた手の行は、続けて押した数だけ進む", () => {
    const { press, times } = setUp();
    for (let i = 0; i < 4; i++) press("follow");
    expect(times()).toBe(4);
});

it("ほかの行を選んだ直後に、同じ所へ来た別の手は、続けて押しても選ばない", () => {
    const { press, times } = setUp();
    press("other");
    press("follow");
    press("other");
    expect(times()).toBe(1);
    // 間を空けるか、別の所を押したら、選び直したもの。
    press("other", { after: 800 });
    press("other", { x: 60 });
    expect(times()).toBe(3);
    // キーで選んだときと、手を選ばないボタンは止めない。
    press("other", { detail: 0 });
    press("none");
    expect(times()).toBe(5);
});

it("受けなかった押しからも間を数え、押し続けている間は、見ていない手を選ばない", () => {
    const { press, times } = setUp();
    press("other");
    for (let i = 0; i < 6; i++) press(i % 2 ? "other" : "follow", { after: 400 });
    expect(times()).toBe(1);
    press("follow", { after: 800 });
    press("follow");
    expect(times()).toBe(3);
});
