import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
import { COCO_IMAGE } from "./layout-local";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const ALL_SIZES = Object.entries({ ...SIZES, ...LANDSCAPE_SIZES });
const LONG_NAME = "my-very-long-evaluation-function-name_halfkp_256x2-32-32_epoch0400_final";
/** 配布 AI のファイルの代わり。同じ中身だと保存済みとみなされるので、AI ごとに変える。 */
const fileOf = (presetKey: string) => Buffer.from(presetKey.repeat(512));

/** 配布 AI のファイルの要求。試験が答えるまで、画面はダウンロード中のまま止まる。 */
interface FileRequests {
    next: () => Promise<Route>;
}

/** 配布 AI の一覧は同梱のものを使い、ファイルだけを同じオリジンの小さいものに差し替える。 */
async function routePresets(page: Page, baseURL: string): Promise<FileRequests> {
    const origin = new URL(baseURL).origin;
    const manifest = JSON.parse(
        readFileSync(new URL("../nnue/manifest.json", import.meta.url), "utf8"),
    );
    for (const preset of manifest.presets) {
        preset.url = `${origin}/nnue/files/${preset.presetKey}.bin`;
        const file = fileOf(preset.presetKey);
        preset.size = file.byteLength;
        preset.sha256 = createHash("sha256").update(file).digest("hex");
        if (preset.iconUrl) preset.iconUrl = origin + COCO_IMAGE;
    }
    const waiting: Route[] = [];
    await page.route(/\/nnue\/manifest\.json$/, (route) => route.fulfill({ json: manifest }));
    await page.route(/\/nnue\/files\/\w+\.bin$/, (route) => {
        waiting.push(route);
    });
    return {
        next: async () => {
            await expect.poll(() => waiting.length, { message: "ファイルの要求" }).toBe(1);
            return waiting.splice(0)[0];
        },
    };
}

async function openLibrary(page: Page, baseURL: string | undefined): Promise<FileRequests> {
    const url = baseURL ?? "";
    await routeApi(page, url);
    const files = await routePresets(page, url);
    await page.goto("/nnue");
    await expect(rowButton(page, "ramu", "primary")).toBeVisible();
    return files;
}

const rowButton = (scope: Page | Locator, key: string, action: string) =>
    scope.locator(`[data-nnue-row="${key}"] [data-row-action="${action}"]`);
const addButton = (scope: Page | Locator) =>
    scope.getByRole("button", { name: "ファイルから追加", exact: true });
const primaries = (scope: Page | Locator) => ({
    "COCO の主ボタン": rowButton(scope, "coco", "primary"),
    "RAMU の主ボタン": rowButton(scope, "ramu", "primary"),
    ファイルから追加: addButton(scope),
});

/** 端末に保存した AI を、一覧に出る分だけ書き込む（中身は使わない）。 */
const saveModels = (page: Page, names: readonly string[]) =>
    page.evaluate(
        (models) =>
            new Promise<void>((resolve, reject) => {
                const opening = indexedDB.open("shogi-nnue-storage");
                opening.onerror = () => reject(opening.error);
                opening.onsuccess = () => {
                    const db = opening.result;
                    const tx = db.transaction("nnue-meta", "readwrite");
                    for (const [index, displayName] of models.entries()) {
                        tx.objectStore("nnue-meta").put({
                            id: `saved-${index}`,
                            displayName,
                            originalFileName: `${displayName}.nnue`,
                            size: 64_000_000,
                            contentHashSha256: `saved-${index}`,
                            source: "user-uploaded",
                            createdAt: index + 1,
                            verified: true,
                            fvScale: 24,
                        });
                    }
                    tx.onerror = () => reject(tx.error);
                    tx.oncomplete = () => {
                        db.close();
                        resolve();
                    };
                };
            }),
        names,
    );

for (const [size, viewport] of ALL_SIZES) {
    test.describe(`${size} の画面`, () => {
        test.use({ viewport });

        test(`配布 AI の操作は、ダウンロード・計測・失敗のどこでも送らずに届き、動かない ${size}`, async ({
            page,
            baseURL,
        }) => {
            const files = await openLibrary(page, baseURL);
            const targets = primaries(page);
            const [coco, ramu] = [targets["COCO の主ボタン"], targets["RAMU の主ボタン"]];
            const check = async () => {
                await expectNoPageScroll(page);
                await expectReachable(targets);
            };
            await check();

            await expectStill(targets, async () => {
                await coco.click();
                await expect(coco).toHaveAccessibleName("「COCO」のダウンロードをやめる");
            });
            await check();

            const remove = rowButton(page, "coco", "delete");
            await expectStill(targets, async () => {
                await (await files.next()).fulfill({ body: fileOf("coco") });
                await expect(remove).toBeEnabled();
            });
            await check();

            const measure = rowButton(page, "coco", "measure");
            const saved = { ...targets, 削除: remove, 測る: measure };
            await expectReachable(saved);
            await expectStill(saved, async () => {
                await measure.click();
                await expect(measure).toBeEnabled({ timeout: 30_000 });
            });

            await expectStill(saved, async () => {
                await ramu.click();
                await (await files.next()).abort();
                await expect(ramu).toContainText("再試行");
                await expect(page.locator('[data-nnue-row="ramu"]')).toContainText("失敗しました");
            });
            await check();
        });

        test(`追加した AI が 3 個あっても、追加と配布 AI の操作は送らずに届き、知らせで動かない ${size}`, async ({
            page,
            baseURL,
        }) => {
            await openLibrary(page, baseURL);
            await saveModels(page, ["b", "c", LONG_NAME]);
            await page.reload();
            await expect(rowButton(page, "ramu", "primary")).toBeVisible();
            await expectNoPageScroll(page);
            await expectReachable(primaries(page));

            const added = page.getByRole("button", { name: /^追加した AI/ });
            if (await added.isVisible()) await added.click();
            const settings = page.getByRole("button", { name: `「${LONG_NAME}」の設定` });
            const targets = {
                設定: settings,
                削除: page.getByRole("button", { name: `「${LONG_NAME}」を削除` }),
                ファイルから追加: addButton(page),
            };
            await expectReachable(targets);
            await expectStill(targets, async () => {
                await settings.click();
                const dialog = page.getByRole("alertdialog");
                await dialog.getByRole("button", { name: "保存" }).click();
                await expect(dialog).toBeHidden();
                await expect(
                    page.getByRole("button", { name: "メッセージを閉じる" }),
                ).toBeVisible();
            });
            await expectNoPageScroll(page);
            await expectReachable({
                ...targets,
                メッセージを閉じる: page.getByRole("button", { name: "メッセージを閉じる" }),
            });
        });

        test(`AI の追加のダイアログは、方式を選んでも係数の失敗でも決定の行が見えて動かない ${size}`, async ({
            page,
            baseURL,
        }) => {
            // 形式を確かめる部品が無いときは、ファイルの中身によらずダイアログが開く。
            await page.route(/\.wasm(\?|$)/, (route) => route.abort());
            await openLibrary(page, baseURL);
            await page
                .getByLabel("AI の一覧")
                .locator('input[type="file"]')
                .setInputFiles({
                    name: `${LONG_NAME}.nnue`,
                    mimeType: "application/octet-stream",
                    buffer: fileOf("other"),
                });
            const dialog = page.getByRole("alertdialog");
            const buttons = {
                追加: dialog.getByRole("button", { name: "追加", exact: true }),
                キャンセル: dialog.getByRole("button", { name: "キャンセル" }),
            };
            await dialog.evaluate((element) =>
                Promise.all(element.getAnimations().map((animation) => animation.finished)),
            );
            const mode = dialog.getByLabel("LayerStacks の振り分け方式");
            const fields = {
                ...buttons,
                表示名: dialog.getByLabel("表示名"),
                FV_SCALE: dialog.getByLabel(/^FV_SCALE/),
                振り分け方式: mode,
            };
            await expectReachable({
                ...fields,
                足りない項目: dialog.getByText("FV_SCALE を入力してください"),
            });
            await expectStill(buttons, async () => {
                await mode.selectOption("progresskpabsq16");
                await expect(dialog.getByLabel(/^進行度バケット数/)).toBeVisible();
            });
            await expectStill(buttons, async () => {
                await dialog.getByLabel(/^進行度係数ファイル/).setInputFiles({
                    name: "bad.bin",
                    mimeType: "application/octet-stream",
                    buffer: fileOf("other"),
                });
                await expect(dialog.getByRole("alert")).toBeVisible();
            });
            await expectReachable({
                ...fields,
                バケット数: dialog.getByLabel(/^進行度バケット数/),
                係数ファイル: dialog.getByLabel(/^進行度係数ファイル/),
                失敗の理由: dialog.getByRole("alert"),
            });
        });

        test(`対局の設定から開いた AI の一覧でも、配布 AI の操作は送らずに届く ${size}`, async ({
            page,
            baseURL,
        }) => {
            const files = await openLibrary(page, baseURL);
            await saveModels(page, [LONG_NAME]);
            await page.goto("/play");
            await page.getByRole("button", { name: /詳細設定/ }).click();
            await page.getByRole("button", { name: "AI（評価関数）" }).click();
            const dialog = page.getByRole("dialog", { name: "AI（評価関数）" });
            await expect(rowButton(dialog, "ramu", "primary")).toBeVisible();
            const close = {
                閉じる: dialog
                    .getByRole("button", { name: "閉じる" })
                    .filter({ hasText: "閉じる" }),
            };
            await expectReachable({ ...primaries(dialog), ...close });
            // 保存量の文が変わっても、長い知らせが出ても、隣の「閉じる」は動かない。
            await expectStill(close, async () => {
                await rowButton(dialog, "coco", "primary").click();
                await (await files.next()).fulfill({ body: fileOf("coco") });
                await expect(rowButton(dialog, "coco", "delete")).toBeEnabled();
            });
            await dialog.getByRole("button", { name: /^追加した AI/ }).click();
            await expectStill(close, async () => {
                await rowButton(dialog, "saved-0", "settings").click();
                await page.getByRole("alertdialog").getByRole("button", { name: "保存" }).click();
                await expect(dialog.getByText(/^設定を保存しました/)).toBeVisible();
            });
            await expectReachable(close);
        });
    });
}

test("保存した AI の一覧が遅れて届いても、見出しと追加のボタンは動かない laptop", async ({
    page,
    baseURL,
}) => {
    await page.setViewportSize(SIZES.laptop);
    await openLibrary(page, baseURL);
    await saveModels(page, ["b", "c"]);
    // 書き込みの取引を続けている間、アプリの読み取りは待たされる。
    await page.addInitScript(() => {
        const opening = indexedDB.open("shogi-nnue-storage");
        opening.onsuccess = () => {
            const store = opening.result
                .transaction("nnue-meta", "readwrite")
                .objectStore("nnue-meta");
            const hold = () => {
                if (document.documentElement.dataset.releaseList !== undefined) return;
                store.count().onsuccess = hold;
            };
            hold();
        };
    });
    await page.reload();
    const loading = page.getByLabel("AI の一覧").getByText("読み込み中...").first();
    await expect(loading).toBeVisible();
    await expectStill(
        {
            配布AIの見出し: page.getByRole("heading", { name: "配布 AI", exact: true }),
            追加したAIの見出し: page.getByRole("heading", { name: "追加した AI", exact: true }),
            ファイルから追加: addButton(page),
        },
        async () => {
            await page.evaluate(() => {
                document.documentElement.dataset.releaseList = "";
            });
            await expect(rowButton(page, "ramu", "primary")).toBeVisible();
            await expect(rowButton(page, "saved-1", "settings")).toBeVisible();
        },
    );
    await expectReachable(primaries(page));
});

test("アカウントの一覧を裏で取り直しても、行の操作は動かない se", async ({ page, baseURL }) => {
    await page.setViewportSize(SIZES.se);
    const url = baseURL ?? "";
    await routeApi(page, url);
    await routePresets(page, url);
    await page.route(/\/api\/auth\/session$/, (route) =>
        route.fulfill({
            json: { authenticated: true, user: { id: "u1", displayName: "ラム太郎" } },
        }),
    );
    const file = (id: string, uploadStatus: string) => ({
        id,
        originalFilename: `${id}.nnue`,
        sizeBytes: 64_000_000,
        sha256Hex: id,
        createdAt: "2026-12-01T00:00:00Z",
        completedAt: null,
        uploadStatus,
    });
    const waiting: Route[] = [];
    let hold = false;
    await page.route(/\/api\/nnue\/files$/, (route) => {
        if (hold) waiting.push(route);
        else
            return route.fulfill({
                json: { files: [file("saved", "completed"), file("sending", "pending")] },
            });
    });
    await page.clock.install();
    await page.goto("/nnue");
    await page.getByRole("button", { name: /^追加した AI/ }).click();
    const targets = {
        削除: rowButton(page, "saved", "delete"),
        使う: rowButton(page, "saved", "use"),
    };
    await expectReachable(targets);
    await expectStill(targets, async () => {
        hold = true;
        await page.clock.fastForward(31_000);
        await expect.poll(() => waiting.length, { message: "取り直しの要求" }).toBe(1);
    });
});

test("前半が同じ長い名前の AI は、一覧で末尾まで見分けられる se", async ({ page, baseURL }) => {
    await page.setViewportSize(SIZES.se);
    await openLibrary(page, baseURL);
    const prefix = "tatara_halfkp_256x2-32-32_dual-label_warm-restart_2026-12-31_run42";
    await saveModels(page, [`${prefix}_epoch0400_final`, `${prefix}_epoch0800_final`]);
    await page.reload();
    await page.getByRole("button", { name: /^追加した AI/ }).click();
    for (const [key, tail] of [
        ["saved-0", "epoch0400_final"],
        ["saved-1", "epoch0800_final"],
    ]) {
        const name = page.locator(`[data-nnue-row="${key}"] h3`);
        await expect(name.locator("[aria-hidden]")).toHaveText(new RegExp(`${tail}$`));
        expect(
            await name.evaluate((element) => element.scrollHeight - element.clientHeight),
            "切れている高さ",
        ).toBeLessThanOrEqual(0);
    }
});

test("ダウンロードの途中で別の画面へ移って戻ると、続きが見えて止められる pc", async ({
    page,
    baseURL,
}) => {
    await page.setViewportSize(SIZES.pc);
    const files = await openLibrary(page, baseURL);
    const coco = rowButton(page, "coco", "primary");
    await coco.click();
    await files.next();
    await page.getByRole("link", { name: "研究ノート" }).first().click();
    await expect(page).toHaveURL(/\/studies/);
    await page.goBack();
    await expect(coco).toHaveAccessibleName("「COCO」のダウンロードをやめる");
    await expect(rowButton(page, "ramu", "primary")).toBeDisabled();
    await coco.click();
    await expect(coco).toHaveText(/ダウンロード$/);
    await expect(rowButton(page, "ramu", "primary")).toBeEnabled();
});

test("指で操作する端末では、行の操作とスレッド数の高さが 40px 以上ある sp", async ({
    page,
    baseURL,
}) => {
    test.skip(!(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)));
    await page.setViewportSize(SIZES.sp);
    const files = await openLibrary(page, baseURL);
    await rowButton(page, "coco", "primary").click();
    await (await files.next()).fulfill({ body: fileOf("coco") });
    await expect(rowButton(page, "coco", "delete")).toBeEnabled();
    const heights = await page
        .locator('[data-nnue-row="coco"]')
        .locator("button, select")
        .evaluateAll((controls) =>
            controls.map((control) => Math.round(control.getBoundingClientRect().height)),
        );
    expect(heights.length).toBeGreaterThanOrEqual(4);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(40);
});
