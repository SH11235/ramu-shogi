import { expect, type Page, test } from "@playwright/test";
import { LOCALES, type Locale, localizePath } from "@shogi/i18n";

// スマホ・iPad 縦・iPad 横・PC
const WIDTHS = [
    { name: "390", width: 390, height: 844 },
    { name: "820", width: 820, height: 1180 },
    { name: "1180", width: 1180, height: 820 },
    { name: "1280", width: 1280, height: 800 },
] as const;

interface Screen {
    name: string;
    /** 接頭辞なしのパス。公開ページは言語別の URL で、ほかは覚えた言語 (cookie) で開く */
    path: string;
    public: boolean;
    ready: (page: Page) => Promise<unknown>;
    /** 開いたあとの操作 (メニューを開くなど) */
    act?: (page: Page) => Promise<void>;
    /** ボタンの文字が枠や隣の部品に重なっていないかも確かめる */
    checkTextOverlaps?: boolean;
    extraWidths?: readonly { name: string; width: number; height: number }[];
}

const mainReady = (page: Page) => page.locator("main").first().waitFor();

// 3 手目から分かれる 3 手の変化を持つ棋譜。棋譜の欄に変化の行 (手数と削除のボタン) が出る。
const KIFU_WITH_VARIATION = [
    "1 ７六歩(77)",
    "2 ３四歩(33)",
    "3 ２六歩(27)",
    "4 ８四歩(83)",
    "5 ２五歩(26)",
    "",
    "変化：3手",
    "3 ２二角成(88)",
    "4 ２二銀(31)",
    "5 ６八銀(79)",
].join("\n");

/** 棋譜を貼って研究ノートを作り、棋譜の欄を出す (スマホは棋譜のタブに切り替える) */
async function openStudyWithVariations(page: Page): Promise<void> {
    await page.locator("main form textarea").first().fill(KIFU_WITH_VARIATION);
    await page.locator("main form button[type=submit]").first().click();
    await page.waitForURL(/\/studies\/[^/]+$/);
    const movesTab = page.locator("#study-tab-moves");
    if ((page.viewportSize()?.width ?? 0) < 768) await movesTab.click();
    await page.locator("ol li").first().waitFor();
}

const SCREENS: readonly Screen[] = [
    {
        name: "home",
        path: "/",
        public: true,
        ready: (page) => page.locator("main nav a").first().waitFor(),
    },
    {
        name: "menu",
        path: "/",
        public: true,
        ready: (page) => page.locator("main nav a").first().waitFor(),
        act: async (page) => {
            await page.locator("header button[aria-expanded]").first().click();
            await page.getByRole("dialog").waitFor();
        },
    },
    // 公開ページも言語の接頭辞つきの URL で開く (本文が訳し終わっていなくても画面は使える)
    { name: "play", path: "/play", public: true, ready: mainReady },
    {
        name: "nnue",
        path: "/nnue",
        public: true,
        ready: (page) => page.locator("main li").first().waitFor(),
    },
    { name: "privacy", path: "/privacy", public: true, ready: mainReady },
    {
        name: "studies",
        path: "/studies",
        public: false,
        // 一覧の読み込みが終わってから撮る (読み込み中の表示を撮らない)
        ready: (page) => page.locator("main textarea").first().waitFor(),
    },
    { name: "online", path: "/online", public: false, ready: mainReady },
    { name: "auth", path: "/auth", public: false, ready: mainReady },
    { name: "viewer", path: "/rshogi-viewer", public: true, ready: mainReady },
    { name: "publicGames", path: "/public/games", public: true, ready: mainReady },
    { name: "games", path: "/games", public: false, ready: mainReady },
    { name: "newStudy", path: "/studies/new", public: false, ready: mainReady },
    { name: "createRoom", path: "/online/create", public: false, ready: mainReady },
    {
        name: "study",
        path: "/studies",
        public: false,
        ready: (page) => page.locator("main textarea").first().waitFor(),
        act: openStudyWithVariations,
        checkTextOverlaps: true,
        // 棋譜の欄がいちばん狭くなる、PC の配置に切り替わる幅と、スマホのいちばん狭い幅も見る
        extraWidths: [
            { name: "768", width: 768, height: 1024 },
            { name: "375", width: 375, height: 812 },
        ],
    },
];

interface Problem {
    kind: "page-overflow" | "clipped";
    element: string;
    text: string;
    overflow: number;
}

/** 横にはみ出したページと、幅が足りず切れた文字 (省略記号・overflow で隠れたもの) を集める */
async function findLayoutProblems(page: Page): Promise<Problem[]> {
    return page.evaluate(() => {
        const problems: Problem[] = [];
        const root = document.scrollingElement ?? document.documentElement;
        if (root.scrollWidth > root.clientWidth + 1) {
            problems.push({
                kind: "page-overflow",
                element: "document",
                text: "",
                overflow: root.scrollWidth - root.clientWidth,
            });
        }
        // 選択欄 (select) は選んだ項目の文字を中で描くので、文字の幅を測って欄の内側と比べる
        const canvas = document.createElement("canvas").getContext("2d");
        for (const select of Array.from(document.querySelectorAll("select"))) {
            if (!canvas || select.getClientRects().length === 0) continue;
            const text = select.selectedOptions[0]?.textContent?.trim() ?? "";
            if (!text) continue;
            const style = getComputedStyle(select);
            canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            const available =
                select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const overflow = canvas.measureText(text).width - available;
            if (overflow > 1) {
                problems.push({
                    kind: "clipped",
                    element: `select#${select.id || select.name || ""}`,
                    text: text.slice(0, 60),
                    overflow: Math.round(overflow),
                });
            }
        }
        const hides = (value: string) => value === "hidden" || value === "clip";
        for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
            // 読み上げだけの文 (sr-only) は 1px の箱に収めて隠しているので数えない
            if (el.getClientRects().length === 0 || el.clientWidth <= 1) continue;
            const style = getComputedStyle(el);
            const clipX = hides(style.overflowX);
            const clipY = hides(style.overflowY);
            if (!clipX && !clipY) continue;
            // 隠す箱の内側に、子の要素も含めて文字がはみ出していないか (装飾のはみ出しは数えない)
            // 拡大・縮小 (transform) された箱は、描かれた大きさに合わせて内側を測る
            const box = el.getBoundingClientRect();
            const scaleX = el.offsetWidth > 0 ? box.width / el.offsetWidth : 1;
            const scaleY = el.offsetHeight > 0 ? box.height / el.offsetHeight : 1;
            const inner = {
                left: box.left + el.clientLeft * scaleX,
                top: box.top + el.clientTop * scaleY,
                right: box.left + (el.clientLeft + el.clientWidth) * scaleX,
                bottom: box.top + (el.clientTop + el.clientHeight) * scaleY,
            };
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let overflow = 0;
            let clippedText = "";
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (!node.textContent?.trim()) continue;
                // 省略記号 (…) で切る作りの文字は、デザインの意図として数えない。
                // 内側の送りの欄 (一覧など) で見えない位置にある文字も、送れば見えるので数えない
                let intended = false;
                for (let at = node.parentElement; at && el.contains(at); at = at.parentElement) {
                    const atStyle = getComputedStyle(at);
                    const scrolls = (value: string) => value === "auto" || value === "scroll";
                    if (
                        atStyle.textOverflow === "ellipsis" ||
                        (at !== el && (scrolls(atStyle.overflowX) || scrolls(atStyle.overflowY)))
                    ) {
                        intended = true;
                        break;
                    }
                }
                if (intended) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                for (const rect of Array.from(range.getClientRects())) {
                    if (rect.width === 0 || rect.height === 0) continue;
                    const out = Math.max(
                        clipX ? Math.max(inner.left - rect.left, rect.right - inner.right) : 0,
                        clipY ? Math.max(inner.top - rect.top, rect.bottom - inner.bottom) : 0,
                    );
                    if (out > overflow) {
                        overflow = out;
                        clippedText = node.textContent.trim();
                    }
                }
            }
            if (overflow > 1) {
                const label = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${Array.from(el.classList).slice(0, 3).join(".")}`;
                problems.push({
                    kind: "clipped",
                    element: label,
                    text: clippedText.slice(0, 60),
                    overflow: Math.round(overflow),
                });
            }
        }
        return problems;
    });
}

interface Overlap {
    button: string;
    text: string;
    overflow: number;
}

/**
 * ボタンの文字が、ボタンの枠からはみ出していないか、隣のボタンに重なっていないかを集める。
 * 枠が文字を隠さないボタンでは、はみ出した文字がそのまま枠の外や隣のボタンの上に描かれるので、
 * findLayoutProblems では見つからない (隠す箱の中の文字は findLayoutProblems が見る)。
 */
async function findTextOverlaps(page: Page): Promise<Overlap[]> {
    return page.evaluate(() => {
        const overlaps: Overlap[] = [];
        const buttons = Array.from(document.querySelectorAll<HTMLElement>("body button")).filter(
            (button) => button.getClientRects().length > 0,
        );
        const describe = (button: HTMLElement) =>
            button.getAttribute("aria-label") ?? button.textContent?.trim().slice(0, 40) ?? "";
        for (const button of buttons) {
            const box = button.getBoundingClientRect();
            const others = buttons
                .filter(
                    (other) =>
                        other !== button && !other.contains(button) && !button.contains(other),
                )
                .map((other) => ({ other, rect: other.getBoundingClientRect() }));
            const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const text = node.textContent?.trim();
                if (!text) continue;
                // 読み上げだけの文 (sr-only) は描かれない
                const parent = node.parentElement;
                if (parent && parent.getBoundingClientRect().width <= 1) continue;
                let clipped = false;
                for (let at = parent; at && button.contains(at); at = at.parentElement) {
                    if (getComputedStyle(at).overflowX !== "visible") {
                        clipped = true;
                        break;
                    }
                }
                if (clipped) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                for (const rect of Array.from(range.getClientRects())) {
                    if (rect.width === 0 || rect.height === 0) continue;
                    const out = Math.max(box.left - rect.left, rect.right - box.right);
                    if (out > 1) {
                        overlaps.push({
                            button: describe(button),
                            text,
                            overflow: Math.round(out),
                        });
                    }
                    for (const { other, rect: target } of others) {
                        const x =
                            Math.min(rect.right, target.right) - Math.max(rect.left, target.left);
                        const y =
                            Math.min(rect.bottom, target.bottom) - Math.max(rect.top, target.top);
                        if (x > 1 && y > 1) {
                            overlaps.push({
                                button: `${describe(button)} / ${describe(other)}`,
                                text,
                                overflow: Math.round(x),
                            });
                        }
                    }
                }
            }
        }
        return overlaps;
    });
}

async function openScreen(
    page: Page,
    screen: Screen,
    locale: Locale,
    baseURL: string,
): Promise<void> {
    if (!screen.public) {
        await page.context().addCookies([{ name: "ramu_locale", value: locale, url: baseURL }]);
    }
    await page.goto(screen.public ? localizePath(screen.path, locale) : screen.path);
    await screen.ready(page);
    await screen.act?.(page);
    await page.evaluate(() => document.fonts.ready);
}

for (const screen of SCREENS) {
    for (const locale of LOCALES) {
        for (const size of [...WIDTHS, ...(screen.extraWidths ?? [])]) {
            test(`${screen.name} ${locale} ${size.name}`, async ({ page, baseURL }) => {
                // 画面で起きた例外 (辞書を読む前の t() など) も失敗にする
                const pageErrors: string[] = [];
                page.on("pageerror", (error) => pageErrors.push(error.message));
                await page.setViewportSize({ width: size.width, height: size.height });
                await openScreen(page, screen, locale, baseURL ?? "");
                await page.screenshot({
                    path: `layout-shots/${screen.name}-${locale}-${size.name}.png`,
                    fullPage: true,
                });
                expect(pageErrors).toEqual([]);
                expect.soft(await findLayoutProblems(page)).toEqual([]);
                if (screen.checkTextOverlaps) expect.soft(await findTextOverlaps(page)).toEqual([]);
            });
        }
    }
}

test("検査そのものが、隠す箱からはみ出した文字を見つける", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.locator("main nav a").first().waitFor();
    await page.evaluate(() => {
        const box = document.createElement("div");
        box.style.cssText = "width:60px;overflow:hidden;white-space:nowrap";
        const inner = document.createElement("span");
        inner.textContent = "This label is far too long for its box";
        box.append(inner);
        const decorated = document.createElement("div");
        decorated.style.cssText = "width:60px;height:20px;overflow:hidden";
        decorated.textContent = "ok";
        const wide = document.createElement("div");
        wide.style.cssText = "width:300px;height:5px";
        decorated.append(wide);
        const scaled = document.createElement("div");
        scaled.style.cssText =
            "width:100px;font-size:12px;overflow:hidden;white-space:nowrap;transform:scale(2);transform-origin:0 0";
        scaled.textContent = "fits scaled";
        document.body.append(box, decorated, scaled);
    });
    const problems = await findLayoutProblems(page);
    expect(problems.map((problem) => problem.text)).toEqual([
        "This label is far too long for its box",
    ]);
});

test("検査そのものが、ボタンの枠から出て隣に重なった文字を見つける", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.locator("main nav a").first().waitFor();
    await page.evaluate(() => {
        const row = document.createElement("div");
        row.style.cssText = "display:flex;width:200px;white-space:nowrap";
        const wide = document.createElement("button");
        wide.style.cssText = "width:60px;flex:none";
        wide.textContent = "Overflowing";
        const next = document.createElement("button");
        next.style.cssText = "width:60px;flex:none";
        next.setAttribute("aria-label", "next");
        const truncated = document.createElement("button");
        truncated.style.cssText = "width:60px;flex:none;overflow:hidden;text-overflow:ellipsis";
        truncated.textContent = "Truncated label";
        row.append(wide, next, truncated);
        document.body.prepend(row);
    });
    const overlaps = await findTextOverlaps(page);
    expect(overlaps.map((overlap) => overlap.button)).toEqual([
        "Overflowing",
        "Overflowing / next",
    ]);
});
