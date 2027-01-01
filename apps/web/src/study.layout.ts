import { expect, type Locator, type Page, test } from "@playwright/test";
import { LOCALES, type Locale } from "@shogi/i18n";
import { dragByMouse, dragByTouch, expectNoSideScroll, heldPiece } from "./layout-drag";
import {
    expectNoPageScroll,
    expectReachable,
    expectStill,
    LANDSCAPE_SIZES,
    SIZES,
} from "./layout-fit";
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

type Candidate = {
    score:
        | { kind: "cp"; value: number }
        | { kind: "mate"; winner: "sente" | "gote"; plies: number };
    pv: readonly string[];
};
interface NotePosition {
    candidates?: readonly Candidate[];
    source?: { score: object; pv?: readonly string[] };
    comment?: string;
    depth?: number;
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
        beforeOpen,
    }: {
        kifu: string;
        positions?: readonly NotePosition[];
        locale?: Locale;
        ply?: number;
        /** API の答えを差し替えるときなど、画面を開く直前にすること。 */
        beforeOpen?: () => Promise<void>;
    },
): Promise<void> {
    const url = baseURL ?? "";
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url }]);
    await routeApi(page, url);
    await beforeOpen?.();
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
                                depth: position.depth ?? 17,
                                nodes: 1_500_000,
                                timeMs: 3000,
                                execution: { threads: 1, hashMb: null, parallelWorkers: null },
                                candidates: position.candidates.map((candidate, index) => ({
                                    rank: index + 1,
                                    depth: position.depth ?? 17,
                                    seldepth: position.depth ?? 20,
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
/** これより狭いマスの盤（幅 344px 未満）では、矢印の札を出さない。 */
const LABELED_SQUARE_WIDTH = 39;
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

for (const [name, size] of Object.entries({ laptop: SIZES.laptop, sp: SIZES.sp })) {
    test(`「詰み」を選んでも、保存した候補手が見えたままになる ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, {
            kifu: BISHOP_KIFU,
            positions: [{ candidates: [cp(50, ["7g7f"]), cp(20, ["2g2f"])] }],
        });
        await readOption(page, "mate").click();
        await expect(readOption(page, "mate")).toHaveAttribute("aria-pressed", "true");
        await expectReachable({ ...candidateButtons(page, 1), ...candidateButtons(page, 2) });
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
                        comment: "コメント",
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
                page.locator('[data-move-list-header] ~ ol [role="img"]:visible').first(),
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
            // 移動元を 1 行だけ省くと、その手だけ違う種類の手に見える。同じ字数の手どうしで比べる。
            const origins = await rows.evaluateAll((buttons) => {
                const shown: Record<number, boolean[]> = {};
                for (const button of buttons) {
                    const parts = button.children[2]?.querySelectorAll("[title] > span");
                    if (parts?.length !== 2) continue;
                    const [move, origin] = [parts[0], parts[1]];
                    const length = move.textContent?.length ?? 0;
                    const top = origin.getBoundingClientRect().top;
                    shown[length] ??= [];
                    shown[length].push(
                        origin.checkVisibility() && top < move.getBoundingClientRect().bottom,
                    );
                }
                return Object.values(shown).map((row) => new Set(row).size);
            });
            expect(Math.max(0, ...origins), "移動元を出すか省くかが、行で揃う").toBeLessThanOrEqual(
                1,
            );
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
    ...LANDSCAPE_SIZES,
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
            変化を作る: confirm.locator('[data-usage-action="study.pv_add_variation"]'),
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
        await expectReachable({
            最初へ: preview.getByRole("button", { name: "読み筋の最初へ" }),
            前の手: preview.getByRole("button", { name: "読み筋を1手戻る" }),
            次の手: next,
            最後へ: preview.getByRole("button", { name: "読み筋の最後へ" }),
            手数: count,
            ...(name in LANDSCAPE_SIZES
                ? { "1 手目": preview.locator(".font-mono > button").first() }
                : {}),
        });
        await expectStill({ 次の手: next, 盤: preview.locator("[data-square='5i']") }, async () => {
            await next.click();
            await expect(count).toHaveText(/^1\//);
        });
    });
}

for (const [name, size] of Object.entries({ pc: SIZES.pc, hd: SIZES.hd })) {
    test(`いちばん上の段へ向かう「最善手」の札が、盤の端で切れない ${name}`, async ({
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

for (const [name, size] of Object.entries({ ...DESKTOPS, ...PHONES, se: SIZES.se })) {
    test(`矢印には、読める大きさの札か順位の番号を必ず付ける ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, {
            kifu: SILVER_KIFU,
            positions: [{ candidates: [cp(50, ["7g7f"]), cp(20, ["2g2f"]), cp(10, ["9g9f"])] }],
        });
        await expect(
            page.locator("[data-testid=shogi-board-arrows]:visible").first(),
        ).toBeVisible();
        const tags = page.locator("[data-arrow-label]:visible, [data-arrow-rank]:visible");
        const arrows = await page.locator("[data-arrow]:visible").count();
        expect(arrows).toBeGreaterThan(1);
        await expect(tags).toHaveCount(arrows);
        const sizes = await tags.evaluateAll((labels) =>
            labels.map((label) => Number.parseFloat(getComputedStyle(label).fontSize)),
        );
        expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11);
        // 言葉の札を出さない盤では、第一候補にも番号を付ける。
        const wide = ((await square(page).boundingBox())?.width ?? 0) >= LABELED_SQUARE_WIDTH;
        await expect(page.locator("[data-arrow-label]:visible")).toHaveCount(wide ? 1 : 0);
        await expect(page.locator('[data-arrow-rank="1"]:visible')).toHaveCount(wide ? 0 : 1);
    });
}

/** 隠れた親に切り取られずに、画面に見えている要素の数。 */
const inViewportCount = (locator: Locator) =>
    locator.evaluateAll(
        (elements) =>
            new Promise<number>((resolve) => {
                if (elements.length === 0) return resolve(0);
                const observer = new IntersectionObserver((entries) => {
                    observer.disconnect();
                    resolve(entries.filter((entry) => entry.intersectionRatio > 0.9).length);
                });
                for (const element of elements) observer.observe(element);
            }),
    );

/** 矢印の札を出す大きさの盤では、札が盤の中に収まっていることを確かめる。 */
async function expectLabelInsideBoard(page: Page, emphasis: string): Promise<void> {
    const label = page.locator(`[data-arrow-label="${emphasis}"]:visible`);
    if ((await label.count()) === 0) {
        expect((await square(page).boundingBox())?.width ?? 0, "札を省く盤の大きさ").toBeLessThan(
            LABELED_SQUARE_WIDTH,
        );
        return;
    }
    const corners = await Promise.all(
        ["9a", "1i"].map((name) =>
            page.locator(`[data-square='${name}']:visible`).first().boundingBox(),
        ),
    );
    const box = await label.first().boundingBox();
    const [topLeft, bottomRight] = corners;
    if (!box || !topLeft || !bottomRight) throw new Error("盤か札が画面に無い");
    expect.soft(box.x).toBeGreaterThanOrEqual(topLeft.x - 1);
    expect.soft(box.y).toBeGreaterThanOrEqual(topLeft.y - 1);
    expect.soft(box.x + box.width).toBeLessThanOrEqual(bottomRight.x + bottomRight.width + 1);
    expect.soft(box.y + box.height).toBeLessThanOrEqual(bottomRight.y + bottomRight.height + 1);
}

for (const [name, size] of Object.entries({
    ...DESKTOPS,
    "820x1180": { width: 820, height: 1180 },
    ...PHONES,
    se: SIZES.se,
    small: SIZES.small,
})) {
    for (const locale of ["ja", "en"] as const) {
        test(`悪手の局面の矢印は、解析を切れば最善だった手だけ、入れれば次の手だけになる ${locale} ${name}`, async ({
            page,
            baseURL,
            hasTouch,
        }) => {
            // 幅 320px の端末に、幅を取るスクロールバーは出ない。
            test.skip(name === "small" && !hasTouch);
            await page.setViewportSize(size);
            await openNote(page, baseURL, {
                kifu: BISHOP_KIFU,
                locale,
                ply: 3,
                positions: [
                    { candidates: [cp(50, ["7g7f"])] },
                    { candidates: [cp(60, ["3c3d"])] },
                    { candidates: [cp(40, ["2g2f", "8c8d"])] },
                    // 今の読みで置き換わらない深さの記録にする。
                    { depth: 60, candidates: [cp(-2100, ["2a3c"]), cp(-1900, ["2b3c"])] },
                ],
            });
            const missed = page.locator('[data-arrow="review"]:visible');
            const next = page.locator(
                '[data-arrow="primary"]:visible, [data-arrow="secondary"]:visible',
            );
            const analyze = page.getByRole("switch").first();
            await expect(missed).toHaveCount(1);
            await expect(next).toHaveCount(0);

            // 盤に札が出ない大きさでも、見出しか帯の同じ色の言葉が矢印の意味を伝える。
            const words = page.locator(
                "[data-study-verdict]:visible, [data-study-band-verdict]:visible",
            );
            await expect(words.locator(".text-study-best:visible").first()).toBeInViewport();
            const cutMoves = () =>
                words.evaluateAll((elements) =>
                    elements.flatMap((element) =>
                        Array.from(element.querySelectorAll<HTMLElement>(".truncate"))
                            .filter((move) => move.scrollWidth > move.clientWidth)
                            .map((move) => move.textContent),
                    ),
                );
            expect.soft(await cutMoves(), "切れた手").toEqual([]);

            await expectLabelInsideBoard(page, "review");
            const parts = { 盤: square(page), 候補手の欄: panel(page), 解析: analyze };
            await expectStill(parts, async () => {
                await analyze.click();
                await expect(next.first()).toBeVisible();
            });
            await expect(missed).toHaveCount(0);
            await expectLabelInsideBoard(page, "primary");
            expect.soft(await cutMoves(), "解析を入れた後の切れた手").toEqual([]);
            // 矢印が次の手に替わったら、言葉も次の手を指す。スマホの帯に最善だった手の言葉を残さない。
            const nextWord = page
                .locator("[data-study-next-move].text-study-best:visible")
                .or(page.locator("[data-study-band-verdict] .text-study-best:visible"))
                .filter({ hasText: locale === "ja" ? "次の最善手" : "Best reply" });
            // 見出しに入らない幅では、折り返して隠れた見出しの代わりに読みの帯の言葉が見える。
            // 幅 320px で言葉と手が両方は入らないときは、盤の矢印と同じ見本が代わりをする。
            const swatch = page.locator(
                '[data-study-band-verdict] [data-arrow-swatch="primary"]:visible',
            );
            await expect
                .poll(() => inViewportCount(name === "small" ? nextWord.or(swatch) : nextWord))
                .toBeGreaterThan(0);
            await expect(
                page
                    .locator("[data-study-band-verdict] .text-study-best:visible")
                    .filter({ hasText: locale === "ja" ? /最善だった手|本来は/ : "Best was" }),
            ).toHaveCount(0);
            await expectStill(parts, async () => {
                await analyze.click();
                await expect(missed).toHaveCount(1);
            });
            await expect(next).toHaveCount(0);
        });
    }
}

for (const [name, size] of Object.entries({ ...PHONES, se: SIZES.se })) {
    for (const locale of LOCALES) {
        test(`言葉の札の出ない盤では、帯が盤の矢印を次の手だと言い、手は切れない ${locale} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(size);
            await openNote(page, baseURL, {
                kifu: BISHOP_KIFU,
                locale,
                positions: [
                    { candidates: [cp(50, ["7g7f"]), cp(20, ["2g2f"])] },
                    {},
                    { candidates: [cp(40, ["8h2b+"])] },
                ],
            });
            const row = page.locator("[data-study-band-row]:visible");
            const label = row.locator("[data-study-band-source].text-study-best");
            const wordShown = () =>
                label.evaluate((element) => element.getBoundingClientRect().width > 8);
            const cut = () =>
                row
                    .locator(".truncate")
                    .evaluateAll((moves) =>
                        moves.some((move) => move.scrollWidth > move.clientWidth),
                    );
            const swatch = row.locator('[data-arrow-swatch="primary"]:visible');
            await expect(page.locator('[data-arrow="primary"]:visible')).toHaveCount(1);
            expect(await wordShown()).toBe(true);
            await expect(swatch).toHaveCount(0);
            expect(await cut()).toBe(false);

            // 長い手で言葉が入らない幅では、盤の矢印と同じ見本が代わりをする。
            await page.keyboard.press("ArrowRight");
            await page.keyboard.press("ArrowRight");
            await expect(row).toContainText(locale === "en" ? "Bx22+" : "2二角成");
            await expect(swatch).toHaveCount((await wordShown()) ? 0 : 1);
            expect(await cut()).toBe(false);
        });
    }
}

for (const locale of LOCALES) {
    test(`詰みの評価値と並んでも、帯の手は切れない ${locale} small`, async ({
        page,
        baseURL,
        hasTouch,
    }) => {
        // 幅 320px の端末に、幅を取るスクロールバーは出ない。
        test.skip(!hasTouch);
        await page.setViewportSize(SIZES.small);
        await openNote(page, baseURL, {
            kifu: BISHOP_KIFU,
            locale,
            ply: 3,
            positions: [
                { candidates: [cp(50, ["7g7f"])] },
                { candidates: [cp(60, ["3c3d"])] },
                { candidates: [cp(40, ["8h2b+"])] },
                {
                    depth: 60,
                    candidates: [
                        { score: { kind: "mate", winner: "sente", plies: 12 }, pv: ["2a3c"] },
                    ],
                },
            ],
        });
        const band = page.locator("[data-study-band-verdict]:visible");
        const cut = () =>
            band
                .locator(".truncate")
                .evaluateAll((moves) =>
                    moves
                        .filter((move) => move.scrollWidth > move.clientWidth)
                        .map((move) => move.textContent),
                );
        await expect(band).toBeInViewport();
        expect.soft(await cut(), "切れた手").toEqual([]);
        await page.getByRole("switch").first().click();
        await expect(page.locator('[data-arrow="primary"]:visible')).toHaveCount(1);
        expect.soft(await cut(), "解析を入れた後の切れた手").toEqual([]);
    });
}

test("低い PC の木の画面でも、緑の矢印が最善だった手だと帯が言う", async ({ page, baseURL }) => {
    await page.setViewportSize(SIZES.laptop);
    await openNote(page, baseURL, {
        kifu: BISHOP_KIFU,
        ply: 3,
        positions: [
            { candidates: [cp(50, ["7g7f"])] },
            { candidates: [cp(60, ["3c3d"])] },
            { candidates: [cp(40, ["2g2f", "8c8d"])] },
            { candidates: [cp(-2100, ["2a3c"])] },
        ],
    });
    await page.getByRole("button", { name: "木で見る" }).click();
    const tree = page.getByRole("dialog", { name: "変化の木" });
    await expect(tree.locator('[data-arrow="review"]:visible')).toHaveCount(1);
    const words = tree.locator("[data-study-band-verdict] .text-study-best:visible");
    await expect(words.first()).toBeInViewport();
});

const VARIATION_KIFU = [
    "手合割：平手",
    "1 ７六歩(77)",
    "2 ３四歩(33)",
    "3 ２六歩(27)",
    "4 ４四歩(43)",
    "5 ４八銀(39)",
    "",
    "変化：3手",
    "3 ６六歩(67)",
    "4 ４二飛(82)",
    "5 ６八飛(28)",
].join("\n");
const action = (page: Page, name: string) =>
    page.locator(`[data-usage-action="study.${name}"]:visible`);
const boardWidth = (page: Page) =>
    square(page).evaluate((element) => element.getBoundingClientRect().width);

for (const [name, size] of Object.entries(DESKTOPS)) {
    for (const locale of ["ja", "en"] as const) {
        test(`盤の下の操作が 1 段に収まり、全部押せる ${locale} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(size);
            await openNote(page, baseURL, { kifu: BISHOP_KIFU, locale });
            const bar = page.locator("[data-study-action-bar]");
            const rows = await bar.evaluate((element) => {
                const { left, right } = element.getBoundingClientRect();
                const boxes = Array.from(element.querySelectorAll("button"))
                    .filter((button) => button.checkVisibility())
                    .map((button) => button.getBoundingClientRect());
                return {
                    middles: new Set(boxes.map((box) => Math.round(box.top + box.height / 2))).size,
                    outside: boxes.filter((box) => box.left < left || box.right > right).length,
                };
            });
            expect(rows).toEqual({ middles: 1, outside: 0 });
            await expectReachable({
                ここから対局: action(page, "play_from_position"),
                全体を解析: action(page, "full_analysis_open").first(),
                解析: page.getByRole("switch").first(),
                木で見る: action(page, "tree_view"),
            });
            await expectNoPageScroll(page);
            if (name === "laptop") expect(await boardWidth(page)).toBeGreaterThanOrEqual(33);
        });
    }
}

for (const [name, size] of Object.entries(DESKTOPS)) {
    test(`定跡用の記録を使うかどうかで、盤の下の操作が動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: BISHOP_KIFU });
        const bar = page.locator("[data-study-action-bar]");
        const parts = {
            画像: bar.getByRole("button", { name: /画像/ }),
            保存: bar.getByRole("button", { name: /保存/ }),
            ここから対局: action(page, "play_from_position"),
        };
        await expectStill(parts, async () => {
            await page.evaluate(() => localStorage.setItem("shogi:studyBookRecording", "true"));
            await page.reload();
            await expect(parts.保存).toHaveAttribute("aria-expanded", "false");
        });
    });
}

test("窓を低くしても開き直しても、盤の大きさが高さだけで決まる", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openNote(page, baseURL, { kifu: BISHOP_KIFU });
    const tall = await boardWidth(page);
    await page.setViewportSize(SIZES.laptop);
    await expect.poll(() => boardWidth(page)).toBeLessThan(tall);
    await page.waitForTimeout(300);
    const resized = await boardWidth(page);
    await page.reload();
    await page.locator("[data-study-answer]").first().waitFor();
    await expect.poll(() => boardWidth(page)).toBe(resized);
});

for (const [name, size] of Object.entries(DESKTOPS)) {
    test(`変化を選んでも本譜に戻っても、棋譜の行と「木で見る」が動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: VARIATION_KIFU });
        const parts = {
            盤: square(page),
            木で見る: action(page, "tree_view"),
            "1 手目": page.locator("section ol > li > button:visible").nth(1),
            ここから対局: action(page, "play_from_position"),
        };
        await expectStill(parts, async () => {
            await page.locator("section ol ul button:visible").first().click();
            await action(page, "back_to_main").waitFor();
        });
        await expectReachable({
            本譜に戻る: action(page, "back_to_main"),
            本譜と入れ替える: action(page, "promote_variation"),
            変化を削除: action(page, "delete_variation"),
        });
        await expectStill(parts, async () => {
            await action(page, "back_to_main").click();
            await action(page, "back_to_main").waitFor({ state: "detached" });
        });
    });
}

for (const [name, size] of Object.entries({
    pc: SIZES.pc,
    sp: SIZES.sp,
    "landscape-740": LANDSCAPE_SIZES["landscape-740"],
})) {
    test(`駒を掴んで動かすと手が増え、相手の駒と成りを選ぶ間は掴めない ${name}`, async ({
        page,
        baseURL,
        hasTouch,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: BISHOP_KIFU, ply: 2 });
        const at = (id: string) => page.locator(`[data-square='${id}']:visible`);
        const drag = hasTouch ? dragByTouch : dragByMouse;
        const move = (from: string, to: string, whileHolding?: () => Promise<void>) =>
            drag(page, { from: at(from), to: at(to), whileHolding });
        await dragByMouse(page, { from: at("8c"), to: at("8d") });
        await expect(at("8c").locator("img")).toHaveCount(1);
        const parts = { "9 一": at("9a"), "5 九": square(page) };
        await move("2g", "2f", async () => {
            await page.keyboard.press("Escape");
            await expect(heldPiece(page)).toHaveCount(0);
            await expect(page.locator("[data-move-target]")).toHaveCount(0);
        });
        await expect(at("2f").locator("img")).toHaveCount(0);
        await expect(at("2g").locator("img")).toHaveCount(1);
        await expectStill(parts, async () => {
            await move("2g", "2f", async () => {
                await expect(heldPiece(page)).toHaveAttribute("alt", "先手の歩");
                await expectNoSideScroll(page);
            });
            await expect(at("2f")).toHaveAccessibleName(/先手の歩/);
        });
        await expect(at("2g").locator("img")).toHaveCount(0);
        await page.keyboard.press("ArrowLeft");
        await expect(at("2g").locator("img")).toHaveCount(1);

        await move("8h", "3c");
        const promote = page.getByRole("button", { name: "成る", exact: true });
        await expectReachable({ 成る: promote });
        await dragByMouse(page, { from: at("2g"), to: at("2f") });
        await expect(at("2f").locator("img")).toHaveCount(0);
        await promote.click();
        await expect(at("3c")).toHaveAccessibleName(/先手の角成/);
    });
}

test("「木で見る」の中の盤でも、駒を掴んで変化を足せる pc", async ({ page, baseURL }) => {
    await page.setViewportSize(SIZES.pc);
    await openNote(page, baseURL, { kifu: SILVER_KIFU });
    await action(page, "tree_view").click();
    const dialog = page.getByRole("dialog");
    // 開く動きの途中では、マスの位置がまだ決まらない
    await expect.poll(() => dialog.evaluate((element) => element.getAnimations().length)).toBe(0);
    const at = (id: string) => dialog.locator(`[data-square='${id}']`);
    await dragByMouse(page, {
        from: at("5g"),
        to: at("5f"),
        whileHolding: () => page.keyboard.press("Escape"),
    });
    await expect(dialog).toBeVisible();
    await expect(at("5f").locator("img")).toHaveCount(0);
    await dragByMouse(page, { from: at("5g"), to: at("5f") });
    await expect(at("5f")).toHaveAccessibleName(/先手の歩/);
    await expect(page.locator("button[data-node]", { hasText: "5六歩" })).toBeVisible();
});

for (const [name, size] of Object.entries({ ...PHONES, se: SIZES.se, small: SIZES.small })) {
    test(`3 つの表示で盤が同じ所にあり、主な操作が送らずに見える ${name}`, async ({
        page,
        baseURL,
        hasTouch,
    }) => {
        // 幅 320px の端末に、幅を取るスクロールバーは出ない。
        test.skip(name === "small" && !hasTouch);
        await page.setViewportSize(size);
        await openNote(page, baseURL, {
            kifu: VARIATION_KIFU,
            positions: [
                { candidates: [cp(50, ["7g7f"]), cp(20, ["2g2f"]), cp(10, ["9g9f"])] },
                { candidates: [cp(60, ["3c3d"])] },
            ],
        });
        await expectReachable(candidateButtons(page, 1));
        const parts = { "9 一": page.locator("[data-square='9a']:visible"), "5 九": square(page) };
        await expectStill(parts, async () => {
            await page.locator("#study-tab-graph").click();
            await action(page, "full_analysis_open").waitFor();
        });
        await expectReachable({ 全体を解析: action(page, "full_analysis_open") });
        await expectStill(parts, async () => {
            await page.locator("#study-tab-moves").click();
            await action(page, "tree_view").waitFor();
        });
        const current = page.locator("section ol [aria-current]:visible").first();
        await expectReachable({ 木で見る: action(page, "tree_view"), いまの手: current });
        await expectStill(parts, async () => {
            await page.locator("section ol ul button:visible").first().dispatchEvent("click");
            await action(page, "delete_variation").waitFor();
        });
        await expectReachable({
            本譜と入れ替える: action(page, "promote_variation"),
            変化を削除: action(page, "delete_variation"),
            木で見る: action(page, "tree_view"),
            いまの手: current,
        });
        await expectNoPageScroll(page);
    });
}

for (const [name, size] of Object.entries({ ...PHONES, se: SIZES.se })) {
    test(`棋譜の 2 行目と、グラフの下の件数が、送らずに見える ${name}`, async ({
        page,
        baseURL,
        hasTouch,
    }) => {
        // 背の低い端末に、高さを取るスクロールバーは出ない。
        test.skip(name === "se" && !hasTouch);
        await page.setViewportSize(size);
        await openNote(page, baseURL, {
            kifu: ROOK_KIFU,
            positions: Array.from({ length: 20 }, (_, ply) => ({
                candidates: [cp(ply % 2 ? -600 : 600, longPv(ply, 4)), cp(0, ["9g9f"])],
            })),
        });
        await page.locator("#study-tab-moves").click();
        const rows = page.locator("section ol > li > button:visible");
        await expectReachable({ "1 行目": rows.nth(0), "2 行目": rows.nth(1) });
        await page.locator("#study-tab-graph").click();
        await action(page, "full_analysis_open").waitFor();
        await expectReachable({
            疑問手の数: page.getByRole("region", { name: "見直す手" }).getByText(/^\d+$/).first(),
        });
    });
}

for (const [name, size] of Object.entries(DESKTOPS)) {
    test(`解析の最初の結果が届いても、「全体を解析」が動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: BISHOP_KIFU, ply: 1 });
        const analyze = page.getByRole("switch").first();
        const full = action(page, "full_analysis_open").first();
        await expectStill({ 全体を解析: full }, async () => {
            await analyze.click();
            await candidate(page, 1).waitFor({ timeout: 30_000 });
            await analyze.click();
            await expect(analyze).toHaveAttribute("aria-checked", "false");
        });
    });
}

for (const [name, size] of Object.entries({ sp: SIZES.sp, se: SIZES.se })) {
    test(`開いてから 1 秒の間に、盤が大きさを変えない ${name}`, async ({ page, baseURL }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: BISHOP_KIFU });
        await page.addInitScript(() => {
            const widths = new Set<number>();
            Object.assign(window, { boardWidths: widths });
            const watch = () => {
                const board = document.querySelector("[data-square='5i']");
                if (board?.checkVisibility({ visibilityProperty: true }))
                    widths.add(Math.round(board.getBoundingClientRect().width));
                requestAnimationFrame(watch);
            };
            requestAnimationFrame(watch);
        });
        await page.reload();
        await square(page).waitFor();
        await page.waitForTimeout(1000);
        const widths = await page.evaluate(() =>
            Array.from((window as unknown as { boardWidths: Set<number> }).boardWidths),
        );
        expect(widths).toHaveLength(1);
    });
}

for (const [name, size] of Object.entries({ laptop: SIZES.laptop, ...PHONES, se: SIZES.se })) {
    for (const locale of ["ja", "en"] as const) {
        test(`解析の設定が送らずに全部見える ${locale} ${name}`, async ({
            page,
            baseURL,
            hasTouch,
        }) => {
            // 背の低い端末に、幅を取るスクロールバーは出ない。
            test.skip(name === "se" && !hasTouch);
            await page.setViewportSize(size);
            await openNote(page, baseURL, { kifu: BISHOP_KIFU, locale });
            if (size.width < 768) {
                await page
                    .getByRole("button", {
                        name: locale === "ja" ? "研究ノートの操作" : "Note actions",
                    })
                    .click();
                await page
                    .getByRole("dialog")
                    .getByRole("button", { name: locale === "ja" ? /^解析の設定/ : /settings/i })
                    .click();
            } else {
                await action(page, "analysis_settings").click();
            }
            const dialog = page.getByRole("dialog").last();
            await dialog.getByRole("combobox").first().waitFor();
            await dialog.evaluate((element) =>
                Promise.all(element.getAnimations().map((animation) => animation.finished)),
            );
            const controls = dialog.locator("select:visible, [role=switch]:visible");
            expect(await controls.count()).toBeGreaterThan(5);
            await expectReachable(
                Object.fromEntries(
                    Array.from({ length: await controls.count() }, (_, index) => [
                        `${index + 1} 番目の設定`,
                        controls.nth(index),
                    ]),
                ),
            );
        });
    }
}

for (const [name, size] of Object.entries({ hd: SIZES.hd, laptop: SIZES.laptop })) {
    test(`「木で見る」の局面の欄が、手を隠さない ${name}`, async ({ page, baseURL }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: VARIATION_KIFU });
        await page.locator("section ol ul button:visible").first().click();
        await action(page, "tree_view").click();
        const dialog = page.getByRole("dialog");
        const dock = dialog.locator("aside").first();
        await dock.locator("[data-square='5i']").waitFor();
        const covered = () =>
            dialog.evaluate((element) => {
                const frame = element.querySelector("section[tabindex='-1']");
                const aside = element.querySelector("aside");
                if (!frame || !aside) return ["木か局面の欄が無い"];
                const area = frame.getBoundingClientRect();
                const dock = aside.getBoundingClientRect();
                return Array.from(frame.querySelectorAll("button"))
                    .filter((button) => {
                        const box = button.getBoundingClientRect();
                        const left = Math.max(box.left, area.left) + 1;
                        return (
                            left < Math.min(box.right, dock.right) &&
                            box.top < dock.bottom &&
                            box.bottom > dock.top
                        );
                    })
                    .map((button) => button.textContent);
            });
        // 開く動きと、選んだ手まで送る動きが終わるのを待つ
        await expect.poll(covered).toEqual([]);
        await expectReachable({
            局面を盤で開く: dock.locator("button").last(),
            読む: dock.locator('[data-study-read-option="read"]'),
        });
    });
}

for (const [name, size] of Object.entries({ ...PHONES, se: SIZES.se, ...LANDSCAPE_SIZES })) {
    test(`スマートフォンの「木で見る」で、選んだ手と操作が送らずに見える ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: VARIATION_KIFU });
        await page.locator("#study-tab-moves").click();
        await page.locator("section ol ul button:visible").first().dispatchEvent("click");
        await action(page, "tree_view").click();
        const dialog = page.getByRole("dialog");
        const selected = dialog.locator("button[data-node].bg-wafuu-kin");
        await selected.waitFor();
        // 開く動きと、選んだ手まで送る動きが終わるのを待つ
        await expect
            .poll(async () => {
                const box = await selected.boundingBox();
                await page.waitForTimeout(200);
                return JSON.stringify(box) === JSON.stringify(await selected.boundingBox());
            })
            .toBe(true);
        await expectReachable({
            選んだ手: selected,
            盤: dialog.locator("[data-square='5i']"),
            読む: dialog.locator('[data-study-read-option="read"]'),
            解析: dialog.getByRole("switch").first(),
            局面を盤で開く: dialog.getByRole("button", { name: "この局面を盤で開く" }),
            盤に戻る: dialog.getByRole("button", { name: "盤に戻る" }),
        });
    });
}

const COMMENT_10_LINES = Array.from({ length: 10 }, (_, index) => `${index + 1} 行目`).join("\n");
const ACTIONS_MENU = { ja: "研究ノートの操作", en: "Note actions" };
const openActions = async (page: Page, locale: keyof typeof ACTIONS_MENU = "ja") => {
    await page.getByRole("button", { name: new RegExp(`^${ACTIONS_MENU[locale]}`) }).click();
    const sheet = page.getByRole("dialog");
    // シートが下から上がりきってから測る。
    await sheet.evaluate((element) =>
        Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );
    return sheet;
};
const openComment = async (page: Page, isPhone: boolean) => {
    if (isPhone) await openActions(page);
    await page.getByRole("button", { name: /^コメントを開く/ }).click();
    return page.locator("#study-comment textarea");
};
const visibleLines = (input: Locator) =>
    input.evaluate((element) => {
        const { lineHeight, paddingTop, paddingBottom } = getComputedStyle(element);
        const padding = Number.parseFloat(paddingTop) + Number.parseFloat(paddingBottom);
        return (element.clientHeight - padding) / Number.parseFloat(lineHeight);
    });
/** 保存できる長さの残りが少ないとき・超えたときの知らせが、切れずに出て、本文の行を減らさない。 */
const expectLengthNotices = async (page: Page, input: Locator, lines: number, label = "") => {
    for (const [length, notice] of [
        [1200, /^あと約 .+まで書けます。$/],
        [1400, /^あと約 .+短くしてください$/],
    ] as const) {
        await input.fill("あ".repeat(length));
        const text = page.locator("#study-comment").getByText(notice);
        await expect(text).toBeInViewport({ ratio: 0.99 });
        const cut = await text.evaluate((element) => element.scrollWidth - element.clientWidth);
        expect.soft(cut, `${label} ${length} 文字の知らせ`).toBeLessThanOrEqual(0);
        expect
            .soft(await visibleLines(input), `${label} ${length} 文字`)
            .toBeGreaterThanOrEqual(lines);
    }
};
const failSaving = (page: Page) =>
    page.evaluate(() => {
        IDBObjectStore.prototype.put = () => {
            throw new DOMException("full", "QuotaExceededError");
        };
    });

for (const [name, size] of Object.entries({
    ...DESKTOPS,
    ...PHONES,
    se: SIZES.se,
    ...LANDSCAPE_SIZES,
})) {
    const isPhone = !(name in DESKTOPS);
    test(`長いコメントを書いても盤が動かず、「完了」が見える ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: BISHOP_KIFU, ply: 1 });
        const parts = { "9 一": page.locator("[data-square='9a']:visible"), "5 九": square(page) };
        await expectStill(parts, async () => {
            const input = await openComment(page, isPhone);
            await expect(input).toBeFocused();
            await input.fill(COMMENT_10_LINES);
        });
        const input = page.locator("#study-comment textarea");
        const done = page.locator("#study-comment").getByRole("button", { name: "完了" });
        await expectReachable({ コメントの入力欄: input, 完了: done });
        if (!isPhone) {
            const edges = await page.locator("#study-comment").evaluate((element) => ({
                comment: element.firstElementChild?.getBoundingClientRect().bottom ?? 0,
                graph: element.previousElementSibling?.getBoundingClientRect().bottom ?? 0,
            }));
            // 下の欄の見出しに途中まで重ねない。
            expect(edges.comment).toBeLessThanOrEqual(edges.graph + 1);
        }
        expect(await visibleLines(input), "見えている行数").toBeGreaterThanOrEqual(5);
        await expectLengthNotices(page, input, 5);
        await input.fill(COMMENT_10_LINES);
        await done.click();
        await expect(input).toBeHidden();
        if (!isPhone) await expectNoPageScroll(page);
    });

    test(`保存に失敗しても盤が動かず、理由まで送らずに読める ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: BISHOP_KIFU });
        await failSaving(page);
        const nav = page.getByRole("button", { name: /最後へ|最後の局面へ/ });
        await expectStill({ 盤: square(page), 最後へ: nav }, async () => {
            await page.locator("[data-square='1g']:visible").click();
            await page.locator("[data-square='1f']:visible").click();
            await page.getByRole("alert").first().waitFor();
        });
        const reason = page.getByText(/不要なデータを消してから/);
        if (isPhone) {
            await expectReachable({ 最後へ: nav });
            await expect(page.getByRole("button", { name: /確認が必要/ })).toBeVisible();
            await openActions(page);
        } else {
            const problem = page.getByRole("button", { name: "保存に失敗" });
            await expectReachable({
                保存に失敗: problem,
                新しいノート: page.getByRole("button", { name: "新しいノート" }),
                共有: page.getByRole("button", { name: "共有", exact: true }),
                最後へ: nav,
            });
            await problem.click();
        }
        await expect(reason).toBeInViewport({ ratio: 0.99 });
    });
}

// 代表の大きさの間の、幅 320px・高さ 553px 以上の画面。
for (const [width, heights] of [
    [320, [553, 568, 580, 600]],
    [360, [553, 590, 601, 615, 620, 621]],
    [375, [560, 600, 610, 615, 616, 650]],
    [412, [553, 601, 615, 616, 650]],
] as const) {
    test(`縦の画面の高さが変わっても、コメントの本文が 3 行見える ${width}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize({ width, height: 700 });
        await openNote(page, baseURL, { kifu: BISHOP_KIFU, ply: 1 });
        const input = await openComment(page, true);
        await input.fill(COMMENT_10_LINES);
        for (const height of heights) {
            await page.setViewportSize({ width, height });
            await expect
                .soft(async () => {
                    expect(await visibleLines(input), `${height}`).toBeGreaterThanOrEqual(3);
                    await expect(input).toBeInViewport({ ratio: 0.99, timeout: 500 });
                })
                .toPass({ timeout: 3000 });
            await expectLengthNotices(page, input, 3, `${height}`);
        }
    });
}

for (const [name, size] of Object.entries({ ...PHONES, se: SIZES.se, ...LANDSCAPE_SIZES })) {
    for (const locale of ["ja", "en"] as const) {
        test(`ノートの操作が、パスを使う設定でも送らずに全部見える ${locale} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(size);
            await page.addInitScript(() => localStorage.setItem("shogi:studyPassEnabled", "true"));
            await openNote(page, baseURL, { kifu: BISHOP_KIFU, locale, ply: 1 });
            const buttons = (await openActions(page, locale)).getByRole("button");
            const targets: Record<string, Locator> = {};
            for (const button of await buttons.all()) {
                targets[(await button.textContent()) ?? ""] = button;
            }
            expect(Object.keys(targets).length).toBeGreaterThanOrEqual(8);
            await expectReachable(targets);
        });
    }
}

for (const [name, size] of Object.entries(PHONES)) {
    test(`変化に入っても、局面の移動のボタンが動かない ${name}`, async ({ page, baseURL }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: VARIATION_KIFU });
        await page.locator("#study-tab-moves").click();
        const parts = {
            最初へ: page.getByRole("button", { name: "最初へ" }),
            最後へ: page.getByRole("button", { name: "最後へ" }),
            盤: square(page),
        };
        await expectStill(parts, async () => {
            await page.locator("section ol ul button:visible").first().dispatchEvent("click");
            await expect(page.getByRole("button", { name: /本譜へ/ })).toContainText("3/5");
        });
    });
}

for (const [name, size] of Object.entries(LANDSCAPE_SIZES)) {
    test(`横に倒すと、盤の右に移動・切り替え・欄が並び、表示を替えても盤が動かない ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, {
            kifu: BISHOP_KIFU,
            ply: 1,
            positions: [{}, { candidates: [cp(50, ["3c3d"]), cp(80, ["8c8d"])] }],
        });
        const corner = page.locator("[data-square='1i']:visible");
        const nav = Object.fromEntries(
            ["最初へ", "10手戻る", "1手戻る", "1手進む", "10手進む", "最後へ"].map((label) => [
                label,
                page.getByRole("button", { name: label, exact: true }),
            ]),
        );
        const tabs = Object.fromEntries(
            ["candidates", "moves", "graph"].map((id) => [id, page.locator(`#study-tab-${id}`)]),
        );
        const fixed = {
            "9 一": page.locator("[data-square='9a']:visible"),
            "1 九": corner,
            ...nav,
            ...tabs,
            書き出し: page.getByRole("button", { name: /^コピー/ }),
            操作: page.getByRole("button", { name: /^研究ノートの操作/ }),
            解析: page.getByRole("switch"),
        };
        await expectReachable({ ...fixed, ...candidateButtons(page, 1) });
        const cell = await corner.boundingBox();
        const first = await nav.最初へ.boundingBox();
        expect(cell && first && first.x - (cell.x + cell.width)).toBeGreaterThan(0);
        // 縦に積むと 17px まで縮む画面でも、駒を読める大きさにする。
        if (size.width >= 740) expect(cell?.width).toBeGreaterThanOrEqual(30);
        await expectStill(fixed, async () => {
            await tabs.moves.click();
            await action(page, "tree_view").waitFor();
        });
        await expectReachable({ 木で見る: action(page, "tree_view") });
        await expectStill(fixed, async () => {
            await tabs.graph.click();
            await action(page, "full_analysis_open").waitFor();
        });
        await expectReachable({ 全体を解析: action(page, "full_analysis_open") });
        await expectNoPageScroll(page);
    });
}

for (const [name, size] of Object.entries({
    "768x481": { width: 768, height: 481 },
    "900x540": { width: 900, height: 540 },
})) {
    test(`低い窓でも、局面の移動が書き出しの行に重ならない ${name}`, async ({ page, baseURL }) => {
        await page.setViewportSize(size);
        await openNote(page, baseURL, { kifu: BISHOP_KIFU, ply: 1 });
        await expectReachable({
            最初の局面へ: page.getByRole("button", { name: "最初の局面へ" }),
            最後の局面へ: page.getByRole("button", { name: "最後の局面へ" }),
            ここから対局: action(page, "play_from_position"),
        });
        await expectNoPageScroll(page);
    });
}

for (const [name, size] of Object.entries(DESKTOPS)) {
    for (const locale of ["ja", "en"] as const) {
        test(`ファイルを保存した知らせが、表題の行のボタンを隠さない ${locale} ${name}`, async ({
            page,
            baseURL,
        }) => {
            const labels = {
                ja: { save: "棋譜をファイルに保存（KIF）", newNote: "新しいノート", share: "共有" },
                en: { save: "Save game record to file (KIF)", newNote: "New note", share: "Share" },
            }[locale];
            await page.setViewportSize(size);
            await openNote(page, baseURL, { kifu: BISHOP_KIFU, locale });
            await page.getByRole("button", { name: labels.save }).click();
            const close = page
                .getByRole("status")
                .getByRole("button", { name: { ja: "閉じる", en: "Close" }[locale] });
            await expectReachable({
                知らせを閉じる: close,
                新しいノート: page.getByRole("button", { name: labels.newNote }),
                共有: page.getByRole("button", { name: labels.share, exact: true }),
            });
        });
    }
}

for (const [name, size] of Object.entries({
    sp: SIZES.sp,
    short: SIZES.short,
    android: SIZES.android,
    laptop: SIZES.laptop,
    "landscape-812": LANDSCAPE_SIZES["landscape-812"],
})) {
    test(`定跡用の書き出しを開いた直後に、局面の 1 行目と書き出すボタンが見える ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        await page.addInitScript(() => {
            localStorage.setItem("shogi:studyBookRecording", "true");
        });
        await openNote(page, baseURL, { kifu: BISHOP_KIFU });
        const analyze = page.getByRole("switch").first();
        await analyze.click();
        await candidate(page, 1).waitFor({ timeout: 30_000 });
        await analyze.click();
        await expect(analyze).toHaveAttribute("aria-checked", "false");
        if (name === "laptop") {
            await page
                .locator("[data-study-action-bar]")
                .getByRole("button", { name: /保存/ })
                .click();
            await action(page, "book_export").click();
        } else {
            await page.getByRole("button", { name: /^コピー/ }).click();
            await page.getByRole("button", { name: "定跡用に書き出す" }).click();
        }
        const dialog = page.getByRole("dialog");
        const row = dialog.locator("tbody tr").first();
        await row.waitFor();
        await dialog.evaluate((element) =>
            Promise.all(element.getAnimations().map((animation) => animation.finished)),
        );
        await expectReachable({
            局面: row.getByRole("button").first(),
            もっと読む: row.getByRole("button").last(),
            書き出す: dialog.locator("button").filter({ hasText: /^書き出す/ }),
        });
    });
}

for (const [name, size] of Object.entries({
    pc: SIZES.pc,
    laptop: SIZES.laptop,
    sp: SIZES.sp,
    short: SIZES.short,
    se: SIZES.se,
    android: SIZES.android,
})) {
    for (const locale of LOCALES) {
        test(`記録と今の読みが並ぶとき、どちらが記録か分かる ${locale} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(size);
            await openNote(page, baseURL, {
                kifu: BISHOP_KIFU,
                locale,
                // 今の読みが追いつかない深さの記録にして、二つを並べたままにする。評価値は手の欄が狭くなる 4 桁にする。
                positions: [{ depth: 60, candidates: [cp(-1283, ["7g7f"]), cp(-1300, ["2g2f"])] }],
            });
            await page.getByRole("switch").first().click();
            const rows = page.locator("[data-study-band-row]:visible");
            await expect(rows).toHaveCount(2, { timeout: 30_000 });
            const labels = await rows.evaluateAll((bands) =>
                bands.map(
                    (band) =>
                        band.querySelector("[data-study-band-source]")?.getBoundingClientRect()
                            .width,
                ),
            );
            for (const width of labels) expect(width).toBeGreaterThan(8);
            const cut = await rows.evaluateAll(
                (bands) =>
                    bands.filter((band) => {
                        const move = band.querySelector("[data-study-band-source]")?.parentElement;
                        return !move || move.scrollWidth > move.clientWidth;
                    }).length,
            );
            expect(cut).toBe(0);
        });
    }
}

for (const [name, size] of Object.entries({
    ...PHONES,
    se: SIZES.se,
    ...LANDSCAPE_SIZES,
    pc: SIZES.pc,
    laptop: SIZES.laptop,
    tablet: { width: 820, height: 1100 },
    "tablet-low": { width: 1000, height: 600 },
})) {
    const isPhone = name in PHONES || name === "se" || name in LANDSCAPE_SIZES;
    test(`見ている間にログインが切れても、盤とメニューが動かず、理由とログインが見える ${name}`, async ({
        page,
        baseURL,
    }) => {
        await page.setViewportSize(size);
        let signedIn = true;
        await openNote(page, baseURL, {
            kifu: BISHOP_KIFU,
            beforeOpen: async () => {
                await page.route("**/api/auth/session", (route) =>
                    route.fulfill({
                        json: signedIn
                            ? { authenticated: true, user: { id: "u1", displayName: "layout" } }
                            : { authenticated: false, user: null },
                    }),
                );
            },
        });
        // 止めている間も使える操作
        const usable: Record<string, Locator> = isPhone
            ? { メニュー: page.getByRole("button", { name: "メニュー", exact: true }) }
            : { ここから対局: action(page, "play_from_position") };
        const parts: Record<string, Locator> = {
            ...usable,
            ...(isPhone && { 候補手のタブ: page.locator("#study-tab-candidates") }),
            "9 一": page.locator("[data-square='9a']:visible"),
            "5 九": square(page),
            最後へ: page.getByRole("button", { name: /最後へ|最後の局面へ/ }),
        };
        const notice = page.getByRole("alert").filter({ hasText: "ログインが切れたため" });
        await expectStill(parts, async () => {
            signedIn = false;
            await page.evaluate(() => window.dispatchEvent(new Event("ramu-auth-session-sync")));
            await notice.waitFor();
        });
        await expectReachable({
            ...usable,
            ログインし直す: notice.getByRole("button", { name: "ログインし直す" }),
        });
        await expect(notice).toBeInViewport({ ratio: 0.99 });
        await expectNoPageScroll(page);
    });
}

for (const locale of LOCALES) {
    for (const [name, size] of Object.entries({
        ...LANDSCAPE_SIZES,
        "landscape-780": { width: 780, height: 360 },
        "landscape-844": { width: 844, height: 390 },
        "landscape-932": { width: 932, height: 430 },
    })) {
        test(`横に倒しても、表示の切り替えが隣のボタンに隠れない ${locale} ${name}`, async ({
            page,
            baseURL,
        }) => {
            await page.setViewportSize(size);
            await openNote(page, baseURL, { kifu: BISHOP_KIFU, locale });
            const tabs = page.getByRole("tablist").first();
            await expect(tabs).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            const { overflow, clipped } = await tabs.evaluate((list) => ({
                overflow: list.scrollWidth - list.clientWidth,
                clipped: [...list.querySelectorAll("span")]
                    .filter(
                        (label) => label.scrollWidth > label.clientWidth && label.clientWidth > 1,
                    )
                    .map((label) => label.textContent),
            }));
            expect(overflow).toBeLessThanOrEqual(0);
            // 幅 812px 未満の英語は、名前が並びきらないので省略する。
            if (locale !== "en" || size.width >= 812) expect(clipped).toEqual([]);
        });
    }
}
