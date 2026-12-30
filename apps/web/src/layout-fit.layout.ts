import { expect, test } from "@playwright/test";
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";

// 検査そのものを、合成した画面で確かめる。期待した失敗は test.fail で受ける。
const FIXTURE = `
    <!doctype html>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
        body { margin: 0; height: 100vh; overflow: hidden; position: relative }
        button { position: absolute; left: 10px; width: 100px; height: 40px }
    </style>
    <button id="inside" style="top: 10px">中</button>
    <button id="below" style="top: calc(100vh - 20px)">下に欠ける</button>
    <button id="covered" style="top: 100px">隠れる</button>
    <div id="cover" style="position: absolute; inset: 90px auto auto 0; width: 200px; height: 60px"></div>
`;

for (const [name, size] of Object.entries({ ...SIZES, ...LANDSCAPE_SIZES })) {
    test(`丸ごと見えている操作と、送れないページを通す ${name}`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.setContent(FIXTURE);
        await expectReachable({ 中: page.locator("#inside") });
        await expectNoPageScroll(page);
    });
}

test("画面の下に欠けた操作を見つける", async ({ page }) => {
    test.fail();
    await page.setContent(FIXTURE);
    await expectReachable({ 下: page.locator("#below") });
});

test("覆われた操作を見つける", async ({ page }) => {
    test.fail();
    await page.setContent(FIXTURE);
    await expectReachable({ 隠れる: page.locator("#covered") });
});

test("縦に送れるページを見つける", async ({ page }) => {
    await page.setContent('<!doctype html><div style="height: 200vh"></div>');
    await expect(async () => {
        const overflow = await page.evaluate(
            () => document.documentElement.scrollHeight - window.innerHeight,
        );
        expect(overflow).toBeGreaterThan(0);
    }).toPass();
    test.fail();
    await expectNoPageScroll(page);
});

test("操作の後に動いた要素を見つける", async ({ page }) => {
    test.fail();
    await page.setContent(FIXTURE);
    await expectStill({ 中: page.locator("#inside") }, () =>
        page.locator("#inside").evaluate((button) => {
            button.style.top = "30px";
        }),
    );
});

test("操作の後も動かない要素を通す", async ({ page }) => {
    await page.setContent(FIXTURE);
    await expectStill({ 中: page.locator("#inside") }, () =>
        page.locator("#covered").evaluate((button) => button.remove()),
    );
});
