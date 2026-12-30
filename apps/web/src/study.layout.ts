import { expect, type Locator, type Page, test } from "@playwright/test";
import { LOCALES, type Locale } from "@shogi/i18n";
import { expectNoPageScroll, expectReachable, expectStill, SIZES } from "./layout-fit";
import { installLayoutHooks, routeApi } from "./layout-setup";

installLayoutHooks();

const BUILTIN_AI_ID = "a29db2fc02fc8b6ab4b527105f5b5df9";
const ROOK_SHUFFLE = ["2h3h", "8b7b", "3h2h", "7b8b"];
const ROOK_KIFU = Array.from(
    { length: 60 },
    (_, index) =>
        `${index + 1} ${["３八飛(28)", "７二飛(82)", "２八飛(38)", "８二飛(72)"][index % 4]}`,
).join("\n");
// 5 文字の指し手 (3三角成) と「同」を含む。
const BISHOP_KIFU = [
    "1 ７六歩(77)",
    "2 ３四歩(33)",
    "3 ３三角成(88)",
    "4 同　桂(21)",
    "5 ２六歩(27)",
    "6 ８四歩(83)",
].join("\n");
const SILVER_KIFU = ["1 ７六歩(77)", "2 ４二銀(31)", "3 ２六歩(27)"].join("\n");

type Candidate = { score: { kind: "cp"; value: number }; pv: readonly string[] };
interface NotePosition {
    candidates?: readonly Candidate[];
    source?: { score: object; pv?: readonly string[] };
    comment?: string;
}

/** 棋譜から研究ノートを作り、`positions`（手数ごとの結果・棋譜の値・コメント）を書き足して開く。 */
async function openNote(
    page: Page,
    baseURL: string | undefined,
    {
        kifu,
        positions = [],
        locale = "ja",
        ply = 0,
    }: { kifu: string; positions?: readonly NotePosition[]; locale?: Locale; ply?: number },
): Promise<void> {
    const url = baseURL ?? "";
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url }]);
    await routeApi(page, url);
    await page.addInitScript(() => {
        localStorage.setItem("shogi:studyReadMode", '"stop"');
        // 配布 AI の一覧を読めると既定の AI がダウンロードの要るものになり、確認の画面で止まる
        localStorage.setItem(
            "shogi:analysisNnueSelection",
            JSON.stringify({ presetKey: null, nnueId: null }),
        );
    });
    await page.goto("/studies");
    await page.locator("main form textarea").first().fill(kifu);
    await page.locator("main form button[type=submit]").first().click();
    await page.waitForURL(/\/studies\/[^/]+$/);
    await page.locator("[data-study-answer]").first().waitFor();
    if (positions.length > 0) {
        const studyId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
        const write = () =>
            page.evaluate(
                async ({ studyId, positions, layerId }) => {
                    const request = <T>(target: IDBRequest<T>) =>
                        new Promise<T>((resolve, reject) => {
                            target.onsuccess = () => resolve(target.result);
                            target.onerror = () => reject(target.error);
                        });
                    const db = await request(indexedDB.open("ramu-studies"));
                    const store = db.transaction("docs", "readwrite").objectStore("docs");
                    const record = await request(store.get(studyId));
                    if (!record) {
                        db.close();
                        return false;
                    }
                    const { nodes, rootId } = record.doc.tree;
                    const results: Record<string, unknown> = {};
                    let nodeId = rootId;
                    for (const [ply, position] of positions.entries()) {
                        const node = nodes[nodeId];
                        if (position.comment) node.comment = position.comment;
                        if (position.source) {
                            node.source = {
                                kind: "csa",
                                elapsedMs: null,
                                pv: null,
                                ...position.source,
                            };
                        }
                        if (position.candidates) {
                            results[nodeId] = {
                                runId: `layout-${ply}`,
                                completion: "completed",
                                depth: 17,
                                nodes: 1_500_000,
                                timeMs: 3000,
                                execution: { threads: 1, hashMb: null, parallelWorkers: null },
                                candidates: position.candidates.map((candidate, index) => ({
                                    rank: index + 1,
                                    depth: 17,
                                    seldepth: 20,
                                    ...candidate,
                                })),
                            };
                        }
                        nodeId = node.children[0];
                    }
                    record.doc.layers = [
                        {
                            id: layerId,
                            spec: {
                                version: 2,
                                engine: { kind: "builtin" },
                                rules: { variant: "standard" },
                                evaluation: {
                                    nnueSha256: null,
                                    fvScale: null,
                                    progressSha256: null,
                                    layerStacks: null,
                                },
                            },
                            display: { label: "簡易AI", nnueName: "簡易AI" },
                            results,
                        },
                    ];
                    await request(store.put(record));
                    db.close();
                    return true;
                },
                { studyId, positions, layerId: BUILTIN_AI_ID },
            );
        // 作ったノートの保存は画面が出た後に終わる
        await expect.poll(write).toBe(true);
        await page.reload();
        await page.locator("[data-study-answer]").first().waitFor();
    }
    for (let step = 0; step < ply; step += 1) await page.keyboard.press("ArrowRight");
    await page.evaluate(() => document.fonts.ready);
}

const cp = (value: number, pv: readonly string[]): Candidate => ({
    score: { kind: "cp", value },
    pv,
});
const longPv = (ply: number, length: number) =>
    Array.from({ length }, (_, index) => ROOK_SHUFFLE[(ply + index) % 4]);

const panel = (page: Page) => page.locator("section", { has: page.locator("[data-study-answer]") });
const candidate = (page: Page, rank: number) =>
    page.locator(`[data-candidate-rank="${rank}"]:visible`);
const candidateButtons = (page: Page, rank: number) => ({
    [`候補 ${rank} の読み筋`]: candidate(page, rank).locator("button").first(),
    [`候補 ${rank} の追加`]: candidate(page, rank).locator("button").last(),
});
const readOption = (page: Page, mode: "read" | "mate") =>
    page.locator(`[data-study-read-option="${mode}"]:visible`);
const square = (page: Page) => page.locator("[data-square='5i']:visible").first();

// 候補手の欄にあるボタンのうち、候補手の行・読み方・今の評価のどれでもないもの。
const RECORDED_LINE_BUTTON =
    "section:has([data-study-answer]) button:not([data-candidate-rank] *, [data-study-analysis-band] *)";

const DESKTOPS = {
    pc: SIZES.pc,
    hd: SIZES.hd,
    laptop: SIZES.laptop,
    "1024x768": { width: 1024, height: 768 },
    "1180x820": { width: 1180, height: 820 },
};
const PHONES = { sp: SIZES.sp, short: SIZES.short, android: SIZES.android };

for (const [name, size] of Object.entries({ ...DESKTOPS, ...PHONES })) {
    test(`解析と詰みの前後で、候補手の欄と操作が動かない ${name}`, async ({ page, baseURL }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: BISHOP_KIFU, ply: 1 });
        const analyze = page.getByRole("switch").first();
        const moveList = page.locator("section", {
            has: page.locator("[data-move-list-header]"),
        });
        const parts: Record<string, Locator> = {
            盤: square(page),
            候補手の欄: panel(page),
            読む: readOption(page, "read"),
            解析: analyze,
            ...((await moveList.isVisible()) ? { 棋譜の欄: moveList } : {}),
        };
        await expectStill(parts, async () => {
            await analyze.click();
            await candidate(page, 3).waitFor({ timeout: 30_000 });
            await analyze.click();
            await expect(analyze).toHaveAttribute("aria-checked", "false");
        });
        await expectReachable({
            ...candidateButtons(page, 1),
            ...candidateButtons(page, 2),
            ...candidateButtons(page, 3),
        });
        await expectStill({ ...parts, "候補 1": candidate(page, 1) }, async () => {
            await readOption(page, "mate").click();
            await analyze.click();
            await expect(page.locator("[data-study-answer] summary")).toBeInViewport({
                ratio: 0.99,
                timeout: 30_000,
            });
            await analyze.click();
            await readOption(page, "read").click();
            await candidate(page, 1).waitFor();
        });
        if (!(name in PHONES)) await expectNoPageScroll(page);
    });
}

for (const [name, size] of Object.entries(PHONES)) {
    for (const locale of LOCALES) {
        test(`まだ解析していない局面で、文と「全体を解析」が見える ${locale} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(size);
            await openNote(page, baseURL, { kifu: BISHOP_KIFU, locale, ply: 1 });
            const answer = page.locator("[data-study-answer]");
            await expectReachable({
                候補手の出し方の文: answer.locator("p").first(),
                全体を解析: answer.locator('[data-usage-action="study.full_analysis_open"]'),
            });
        });
    }
}

for (const [name, size] of Object.entries({ ...DESKTOPS, sp: SIZES.sp, short: SIZES.short })) {
    for (const locale of ["ja", "en", "zh-CN", "zh-TW"] as const) {
        test(`棋譜の値と悪手の印があっても、指し手と見出しが切れない ${locale} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(size);
            await openNote(page, baseURL, {
                kifu: BISHOP_KIFU,
                locale,
                ply: 3,
                positions: [
                    { candidates: [cp(50, ["7g7f"])], source: { score: { kind: "cp", value: 0 } } },
                    {
                        candidates: [cp(60, ["3c3d"])],
                        source: { score: { kind: "cp", value: 90 } },
                    },
                    { candidates: [cp(40, ["2g2f"])] },
                    {
                        candidates: [
                            cp(-2100, ["2a3c", "2g2f", "8c8d"]),
                            cp(-1900, ["2b3c", "2g2f"]),
                            cp(-60, ["5a5b"]),
                        ],
                        source: {
                            score: { kind: "mate", winner: "gote", plies: 13 },
                            pv: ["2a3c"],
                        },
                        comment: "コメント",
                    },
                    { candidates: [cp(-2100, ["2g2f"])] },
                ],
            });
            const isPhone = name in PHONES;
            if (isPhone) await page.locator("#study-tab-moves").click();
            const header = page.locator("[data-move-list-header]");
            await header.waitFor();
            const rows = page.locator("ol > li > button:visible");
            await expect(
                page.locator('[data-move-list-header] ~ ol [role="img"]').first(),
            ).toBeVisible();
            const clipped = await header.evaluate((element) => {
                const list = element.parentElement;
                const cells = Array.from(element.children).filter(
                    (cell) => cell.scrollWidth > cell.clientWidth,
                );
                // 指し手の後ろの移動元は、入らないときに省いてよい。指し手そのものは切らない。
                const moves = Array.from(list?.querySelectorAll("ol > li > button") ?? []).filter(
                    (row) => {
                        const cell = row.children[2];
                        const move = cell?.querySelector("[title] > span");
                        return (
                            !move ||
                            move.getBoundingClientRect().right >
                                cell.getBoundingClientRect().right + 1
                        );
                    },
                );
                return [...cells, ...moves].map((cell) => cell.textContent);
            });
            expect.soft(clipped, "切れた見出しと指し手").toEqual([]);
            const lefts = await rows.evaluateAll((buttons) =>
                buttons
                    .map((button) => button.children[2]?.querySelector("[title]"))
                    .filter((move) => move != null)
                    .map((move) => Math.round(move.getBoundingClientRect().left)),
            );
            expect(new Set(lefts).size, "印のある手と無い手で、指し手の左端が揃う").toBe(1);
            if (isPhone) await page.locator("#study-tab-candidates").click();
            await expectReachable({
                ...candidateButtons(page, 1),
                ...candidateButtons(page, 3),
                棋譜の読み筋: page.locator(RECORDED_LINE_BUTTON),
            });
        });
    }
}

for (const [name, size] of Object.entries({
    laptop: SIZES.laptop,
    sp: SIZES.sp,
    short: SIZES.short,
    se: SIZES.se,
    android: SIZES.android,
})) {
    test(`長い読み筋でも、足す確認と読み筋の画面の操作が見える ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, {
            kifu: ROOK_KIFU,
            positions: [
                { candidates: [cp(50, longPv(0, 40)), cp(20, ["7g7f"]), cp(10, ["9g9f"])] },
            ],
        });
        // 確認と読み筋の画面だけを確かめるので、候補手の欄の見え方によらずに開く。
        await candidate(page, 1).locator("button").last().dispatchEvent("click");
        const confirm = page.getByRole("alertdialog");
        await confirm.waitFor();
        await expectReachable({
            分岐を作る: confirm.locator('[data-usage-action="study.pv_add_variation"]'),
        });
        await page.keyboard.press("Escape");
        await confirm.waitFor({ state: "detached" });

        await candidate(page, 1).locator("button").first().dispatchEvent("click");
        const preview = page.getByRole("dialog");
        await preview.waitFor();
        const count = preview.getByText(/^\d+\/40/);
        await expect(count).toHaveText(/^0\//);
        const next = preview.locator("button", { hasText: /^>$/ });
        // 開く動きの途中では、大きさがまだ決まっていない
        await preview.evaluate((element) =>
            Promise.all(element.getAnimations().map((animation) => animation.finished)),
        );
        await expectReachable({ 次の手: next, 手数: count });
        await expectStill({ 次の手: next, 盤: preview.locator("[data-square='5i']") }, async () => {
            await next.click();
            await expect(count).toHaveText(/^1\//);
        });
    });
}

for (const [name, size] of Object.entries({ pc: SIZES.pc, sp: SIZES.sp })) {
    test(`いちばん上の段へ向かう「最善」の札が、盤の端で切れない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, {
            kifu: SILVER_KIFU,
            ply: 3,
            positions: [
                {},
                {},
                {},
                { candidates: [cp(50, ["4b3a"]), cp(80, ["3c3d"]), cp(90, ["8c8d"])] },
            ],
        });
        const label = page.locator('[data-arrow-label="primary"]:visible').first();
        await label.waitFor();
        const board = page.locator("[data-square='3a']:visible").first();
        const [labelBox, squareBox] = [await label.boundingBox(), await board.boundingBox()];
        expect(labelBox?.y ?? 0).toBeGreaterThanOrEqual((squareBox?.y ?? 0) - 1);
        expect(labelBox?.height ?? 0).toBeGreaterThanOrEqual(11);
    });
}
