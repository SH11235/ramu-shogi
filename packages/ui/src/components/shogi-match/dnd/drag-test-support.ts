/**
 * 盤の試験で、駒を掴んで別の要素の上で離す操作。試験の DOM は座標から要素を引けないので、離す先を渡す。
 */

import { act } from "react";

const point = (type: string, clientX: number, init: PointerEventInit = {}) =>
    new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        clientX,
        clientY: 0,
        ...init,
    });

/** 駒を掴んで動かす。離すのは返り値の関数。 */
export async function grabPiece(
    from: Element,
    to: Element | null,
    init?: PointerEventInit,
): Promise<() => Promise<void>> {
    document.elementFromPoint = () => to;
    await act(async () => {
        from.dispatchEvent(point("pointerdown", 0, init));
    });
    await act(async () => {
        document.dispatchEvent(point("pointermove", 40, init));
    });
    return () =>
        act(async () => {
            document.dispatchEvent(point("pointerup", 40, init));
        });
}

export async function dragPiece(
    from: Element,
    to: Element | null,
    init?: PointerEventInit,
): Promise<void> {
    await (await grabPiece(from, to, init))();
}
