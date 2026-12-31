import { expect, type Locator, type Page } from "@playwright/test";

const center = async (target: Locator) => {
    const box = await target.boundingBox();
    if (!box) throw new Error("掴む駒か、離すマスが画面にありません");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** 掴んだ駒の影が画面の右端から出ても、横に送れる余りができないことを確かめる。 */
export async function expectNoSideScroll(page: Page): Promise<void> {
    expect(
        await page.evaluate(() => {
            const { scrollWidth, clientWidth } = document.documentElement;
            return scrollWidth - clientWidth;
        }),
        "ページの横の余り（px）",
    ).toBeLessThanOrEqual(0);
}

/** 掴んだ駒の影 */
export const heldPiece = (page: Page) => page.locator(".z-drag img:visible");

interface Drag {
    from: Locator;
    to: Locator;
    /** 掴んだまま `to` の上にいる間に確かめること */
    whileHolding?: () => Promise<void>;
}

/** マウスで `from` を掴み、`to` の上で離す。 */
export async function dragByMouse(page: Page, { from, to, whileHolding }: Drag): Promise<void> {
    const [start, end] = [await center(from), await center(to)];
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await whileHolding?.();
    await page.mouse.up();
}

/** 指で `from` に触れて `to` まで動かし、離す。`hold` なら、長押しで駒が浮くのを待ってから動かす。 */
export async function dragByTouch(
    page: Page,
    { from, to, whileHolding, hold = true }: Drag & { hold?: boolean },
): Promise<void> {
    const [start, end] = [await center(from), await center(to)];
    const session = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: object[]) =>
        session.send("Input.dispatchTouchEvent", { type, touchPoints } as never);
    await send("touchStart", [start]);
    if (hold) await expect(heldPiece(page)).toBeVisible();
    for (let step = 1; step <= 8; step += 1) {
        const at = (key: "x" | "y") => start[key] + ((end[key] - start[key]) * step) / 8;
        await send("touchMove", [{ x: at("x"), y: at("y") }]);
    }
    await whileHolding?.();
    await send("touchEnd", []);
    await session.detach();
}

/**
 * 1 本目の指で `first` に、2 本目の指で `second` に、長押しに足る間ずつ触れてから、`moving` の指だけを
 * `to` まで動かし、両方を離す。
 */
export async function dragWithTwoFingers(
    page: Page,
    {
        first,
        second,
        moving,
        to,
    }: { first: Locator; second: Locator; moving: "first" | "second"; to: Locator },
): Promise<void> {
    const points = [
        { ...(await center(first)), id: 0 },
        { ...(await center(second)), id: 1 },
    ];
    const start = points[moving === "first" ? 0 : 1];
    const end = { ...(await center(to)), id: start.id };
    const session = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: object[]) =>
        session.send("Input.dispatchTouchEvent", { type, touchPoints } as never);
    await send("touchStart", points.slice(0, 1));
    await page.waitForTimeout(500);
    await send("touchStart", points);
    await page.waitForTimeout(500);
    for (let step = 1; step <= 8; step += 1) {
        const at = (key: "x" | "y") => start[key] + ((end[key] - start[key]) * step) / 8;
        const moved = { x: at("x"), y: at("y"), id: start.id };
        await send(
            "touchMove",
            points.map((point) => (point === start ? moved : point)),
        );
    }
    await send("touchEnd", []);
    await session.detach();
}
