import { expect, type Locator, type Page } from "@playwright/test";

/**
 * 送らずに使えることを確かめる画面の大きさ。スマートフォンの高さは、ブラウザのバーが出ているときの値。
 * 試験の名前の末尾にこの名前を付けると、スマートフォンの大きさはタッチの端末でも走る
 * （playwright.layout.config.ts）。
 */
export const SIZES = {
    pc: { width: 1280, height: 800 },
    hd: { width: 1280, height: 720 },
    laptop: { width: 1366, height: 650 },
    sp: { width: 375, height: 812 },
    short: { width: 390, height: 664 },
    se: { width: 375, height: 553 },
    android: { width: 360, height: 640 },
    small: { width: 320, height: 568 },
} as const;

/** 横に倒したスマートフォン。横向きの並びがある画面だけで確かめる。 */
export const LANDSCAPE_SIZES = {
    "landscape-812": { width: 812, height: 375 },
    "landscape-740": { width: 740, height: 360 },
    "landscape-667": { width: 667, height: 375 },
} as const;

/** 失敗の理由に出す名前と、その要素。 */
type Targets = Readonly<Record<string, Locator>>;

/**
 * 要素がどれも、送らなくても丸ごと画面の中にあり、ほかの要素に覆われていないことを確かめる。
 * 押せない状態の操作も、見えていれば通す。
 */
export async function expectReachable(targets: Targets): Promise<void> {
    for (const [name, target] of Object.entries(targets)) {
        // 位置が 1px 未満ずれた要素は、丸ごと見えていても比が 1 にならない。
        await expect.soft(target, `${name} が画面の中にある`).toBeInViewport({ ratio: 0.99 });
        const cover = await target.evaluate((element) => {
            const { left, top, width, height } = element.getBoundingClientRect();
            const { style } = element as HTMLElement;
            const pointerEvents = style.getPropertyValue("pointer-events");
            const priority = style.getPropertyPriority("pointer-events");
            // 共通の Button は、押せない間 pointer-events: none になり、見えていても elementFromPoint に当たらない。
            const disabled = element.matches(":disabled, [aria-disabled='true']");
            if (disabled) style.setProperty("pointer-events", "auto", "important");
            const hit = document.elementFromPoint(left + width / 2, top + height / 2);
            if (disabled) style.setProperty("pointer-events", pointerEvents, priority);
            if (hit && (element === hit || element.contains(hit))) return null;
            return hit ? hit.outerHTML.slice(0, 120) : "画面の外";
        });
        expect.soft(cover, `${name} の中央を覆う要素が無い`).toBeNull();
    }
}

/** ページを縦に送れないことを確かめる（一覧などの欄の中だけを送る画面で使う）。 */
export async function expectNoPageScroll(page: Page): Promise<void> {
    await expect
        .poll(
            () => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
            { message: "ページの縦の余り（px）" },
        )
        .toBeLessThanOrEqual(0);
}

const boxesOf = async (targets: Targets, sizeMayChange: readonly string[]) => {
    const boxes: Record<string, Record<string, number> | null> = {};
    for (const [name, target] of Object.entries(targets)) {
        const box = await target.boundingBox();
        boxes[name] = box && {
            x: Math.round(box.x),
            y: Math.round(box.y),
            ...(sizeMayChange.includes(name)
                ? {}
                : { width: Math.round(box.width), height: Math.round(box.height) }),
        };
    }
    return boxes;
};

/**
 * 操作の前後で、要素の場所と大きさが同じことを確かめる。`act` は、操作の結果が画面に出るまで待つこと
 * （待たないと、動く前の場所を比べる）。文字が入れ替わって大きさが変わってよい要素は、名前を `sizeMayChange` に
 * 渡すと、左上の場所だけを比べる。
 */
export async function expectStill<Name extends string>(
    targets: Readonly<Record<Name, Locator>>,
    act: () => Promise<unknown>,
    { sizeMayChange = [] }: { sizeMayChange?: readonly NoInfer<Name>[] } = {},
): Promise<void> {
    const before = await boxesOf(targets, sizeMayChange);
    for (const [name, box] of Object.entries(before)) {
        expect(box, `${name} が操作の前に画面にある`).not.toBeNull();
    }
    await act();
    expect
        .soft(await boxesOf(targets, sizeMayChange), "操作の後も場所と大きさが同じ")
        .toEqual(before);
}
