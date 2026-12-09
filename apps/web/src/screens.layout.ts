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
        for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
            const text = (el.textContent ?? "").trim();
            // 読み上げだけの文 (sr-only) は 1px の箱に収めて隠しているので数えない
            if (!text || el.getClientRects().length === 0 || el.clientWidth <= 1) continue;
            const style = getComputedStyle(el);
            const hides = (value: string) => value === "hidden" || value === "clip";
            // 子の要素の文字も含め、overflow で隠している箱からはみ出した分を数える (横と縦)
            const overflowX = hides(style.overflowX) ? el.scrollWidth - el.clientWidth : 0;
            const overflowY = hides(style.overflowY) ? el.scrollHeight - el.clientHeight : 0;
            const overflow = Math.max(overflowX, overflowY);
            if (overflow > 1) {
                const label = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${Array.from(el.classList).slice(0, 3).join(".")}`;
                problems.push({
                    kind: "clipped",
                    element: label,
                    text: text.slice(0, 60),
                    overflow,
                });
            }
        }
        return problems;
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
        for (const size of WIDTHS) {
            test(`${screen.name} ${locale} ${size.name}`, async ({ page, baseURL }) => {
                await page.setViewportSize({ width: size.width, height: size.height });
                await openScreen(page, screen, locale, baseURL ?? "");
                await page.screenshot({
                    path: `layout-shots/${screen.name}-${locale}-${size.name}.png`,
                    fullPage: true,
                });
                expect(await findLayoutProblems(page)).toEqual([]);
            });
        }
    }
}
