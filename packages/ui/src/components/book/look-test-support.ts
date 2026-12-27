import { fireEvent } from "@testing-library/react";
import { vi } from "vitest";

/** マウスのある機械にする。`hovers` を false にすると、指で触る機械。 */
export const stubHover = (hovers = true) =>
    vi.stubGlobal("matchMedia", () => ({ matches: hovers }));

/** 動いた量まで持つ pointermove。jsdom の PointerEvent は動いた量を受け取らない。 */
export function movePointer(element: HTMLElement, movementX = 1, pointerType = "mouse") {
    const event = new MouseEvent("pointermove", { bubbles: true });
    const parts = { pointerType, movementX, movementY: 0 };
    for (const [name, value] of Object.entries(parts)) {
        Object.defineProperty(event, name, { value });
    }
    fireEvent(element, event);
}
