import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { LOCALES, type Locale, localizePath, readLocaleCookie } from "@shogi/i18n";
import { COCO_IMAGE, installLocalLayoutRoutes } from "./layout-local";

const localOnly = process.env.LAYOUT_LOCAL_ONLY === "1";
if (localOnly) {
    const stopRoutes = new WeakMap<BrowserContext, () => Promise<void>>();
    test.beforeEach(async ({ context, baseURL, offline }) => {
        stopRoutes.set(context, await installLocalLayoutRoutes(context, baseURL ?? "", offline));
    });
    test.afterEach(async ({ context }) => {
        await stopRoutes.get(context)?.();
    });
}

// スマホ・iPad 縦・iPad 横・PC
const WIDTHS = [
    { name: "390", width: 390, height: 844 },
    { name: "820", width: 820, height: 1180 },
    { name: "1180", width: 1180, height: 820 },
    { name: "1280", width: 1280, height: 800 },
] as const;

interface Screen {
    name: string;
    /** 接頭辞なしのパス。全画面で言語を覚えさせ、公開ページは言語別の URL で開く */
    path: string;
    public: boolean;
    ready: (page: Page) => Promise<unknown>;
    /** 開いたあとの操作 (メニューを開くなど) */
    act?: (page: Page) => Promise<void>;
    /** ボタンの文字が枠や隣の部品に重なっていないかも確かめる。ほかを覆う欄は、その欄の中だけを比べる */
    checkTextOverlaps?: true | { within: string };
    /** 言語を絞る。省くと全言語で確かめる。 */
    locales?: readonly Locale[];
    /** 幅を絞る。省くと WIDTHS のすべてで確かめる。 */
    widths?: readonly { name: string; width: number; height: number }[];
    extraWidths?: readonly { name: string; width: number; height: number }[];
}

const mainReady = async (page: Page) => {
    await page.locator("main").first().waitFor();
    // 経路の読み込み中も main の中に見出しと読み込み中の印 (Spinner) が出るので、消えるまで待つ
    await page.locator('main [role="status"]:has(.animate-spin)').waitFor({ state: "detached" });
};

/** 対局の記録の一覧 (API の応答)。公開の一覧には公開の記録だけを返す */
function gameListFixture(publicOnly: boolean) {
    const participants = (b: string, w: string) => [
        { seat: "b", userId: null, displayNameSnapshot: b },
        { seat: "w", userId: null, displayNameSnapshot: w },
    ];
    return {
        games: [
            {
                id: "00000000-0000-4000-8000-000000000001",
                roomId: null,
                source: "csa_relay",
                visibility: "public",
                publicId: "layout-room-1765000000000",
                status: "finished",
                result: { winner: "b", reason: "resign" },
                participants: participants("RAMU", "Long Opponent Name For Layout"),
                createdAt: "2026-12-01T09:00:00.000Z",
                finishedAt: "2026-12-01T10:30:00.000Z",
            },
            {
                id: "00000000-0000-4000-8000-000000000002",
                roomId: null,
                source: "online_room",
                visibility: "unlisted",
                publicId: null,
                status: "aborted",
                result: null,
                participants: participants("guest", "RAMU"),
                createdAt: "2026-12-02T09:00:00.000Z",
                finishedAt: null,
            },
        ].filter((game) => !publicOnly || game.visibility === "public"),
        nextCursor: null,
    };
}

/**
 * API は開発サーバーとは別のプロセスで動くので、どの機械でも同じ画面になるよう試験の中で答える。
 * 一覧を描く画面は一覧を返し、ほかは 404 (アプリはバックエンドの無い未ログインとして扱う) にする
 */
async function routeApi(page: Page, baseURL: string): Promise<void> {
    const origin = new URL(baseURL).origin;
    // 後から足した route が先に当たる
    await page.route(
        (url) => url.origin === origin && url.pathname.startsWith("/api/"),
        (route) => route.fulfill({ status: 404, json: { error: "not_found" } }),
    );
    await page.route(
        (url) =>
            (!localOnly || url.origin === origin) && /\/api\/(public\/)?games$/.test(url.pathname),
        (route) =>
            route.fulfill({
                json: gameListFixture(route.request().url().includes("/api/public/")),
            }),
    );
}

interface KnownProblem {
    screen: string;
    width: string;
    kind: Problem["kind"];
    element: string;
    /** これより大きくはみ出したら、崩れが広がったとみなして数える (書体で少し変わるので余裕を持たせる) */
    maxOverflow: number;
    reason: string;
}

/**
 * 既知の崩れ。画面・幅・要素が当たる崩れだけを外し、同じ画面のほかの崩れは数える。
 * 直して起きなくなったら試験が失敗するので、そのときに一覧から消す。
 */
const KNOWN_PROBLEMS: readonly KnownProblem[] = [];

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

// 取り込みリンクの中身。名前は言語によらない長い文で、棋譜は KIFU_WITH_VARIATION を deflate-raw にして
// base64url で書いたもの (盤の下に手数・指し手と分岐の数が並ぶ)。
const IMPORT_NAME = "角換わり 216手まで △8一飛 +124（221 回目の書き出しの末端の局面）";
const IMPORT_KIF =
    "M1R4v2f609a1z9au1DA31-QyUni_Z_LT2bNBfGNjTS5jhfd7JkHljcw1uUwU3u-ZAZW3MNbkMgXJP9k1BSxvpsnF9XRJ59Oeae_3zDJ-1tkN0f5kV8-L5ZOedUzQsLCAmAASetnVoGFsCDFh2tPW1SC-uaUmAA";

/** 棋譜を貼って研究ノートを作り、棋譜の欄の変化の行を出す (スマホは棋譜のタブに切り替える) */
async function openStudyWithVariations(page: Page): Promise<void> {
    await page.locator("main form textarea").first().fill(KIFU_WITH_VARIATION);
    await page.locator("main form button[type=submit]").first().click();
    await page.waitForURL(/\/studies\/[^/]+$/);
    // スマホの配置は棋譜のタブ、PC の配置は棋譜の欄の列見出しが、描き終わった目印になる
    await page.locator("#study-tab-moves, [data-move-list-header]").first().waitFor();
    const movesTab = page.locator("#study-tab-moves");
    if (await movesTab.isVisible()) await movesTab.click();
    // 変化の行 (手を選ぶボタンと削除のボタンが並ぶ行) が出てから、一覧を送って見える位置で測る
    const variationRow = page.locator("ol ul li:has(> button ~ button)").first();
    await variationRow.waitFor({ state: "attached" });
    await variationRow.scrollIntoViewIfNeeded();
}

// 飛車の往復を 100 手続けた棋譜。解析の結果を書き足すと、両者の疑問手と悪手が 2 桁になる。
const LONG_KIFU = Array.from(
    { length: 100 },
    (_, index) =>
        `${index + 1} ${["３八飛(28)", "７二飛(82)", "２八飛(38)", "８二飛(72)"][index % 4]}`,
).join("\n");

interface StudyAi {
    id: string;
    name: string;
    nnueSha256: string | null;
}

const BUILTIN_AI: StudyAi = {
    id: "a29db2fc02fc8b6ab4b527105f5b5df9",
    name: "簡易AI（駒得）",
    nnueSha256: null,
};
const LONG_NAME_AI: StudyAi = {
    id: "b".repeat(32),
    name: "比較用の長い名前の評価関数 2026-12",
    nnueSha256: "b".repeat(64),
};

/** 開いている研究ノートに、AI の結果（疑問手と悪手を多く含む）を 60 手目まで書き足して開き直す */
async function addStudyResults(page: Page, ais: readonly StudyAi[]): Promise<void> {
    const id = new URL(page.url()).pathname.split("/").at(-1) ?? "";
    await page.evaluate(
        async ({ studyId, ais }) => {
            const request = <T>(target: IDBRequest<T>) =>
                new Promise<T>((resolve, reject) => {
                    target.onsuccess = () => resolve(target.result);
                    target.onerror = () => reject(target.error);
                });
            const db = await request(indexedDB.open("ramu-studies"));
            const store = db.transaction("docs", "readwrite").objectStore("docs");
            const record = await request(store.get(studyId));
            const { nodes, rootId } = record.doc.tree;
            const results: Record<string, unknown> = {};
            let ply = 0;
            for (let nodeId = rootId; ply <= 60; nodeId = nodes[nodeId].children[0]) {
                const drop = ply % 6 < 2 ? 450 : 150;
                results[nodeId] = {
                    runId: `layout-${ply}`,
                    completion: "completed",
                    depth: 12,
                    nodes: 150_000,
                    timeMs: 1000,
                    execution: { threads: 1, hashMb: null, parallelWorkers: null },
                    candidates: [
                        {
                            rank: 1,
                            score: { kind: "cp", value: ply % 2 === 0 ? drop : -drop },
                            depth: 12,
                            seldepth: 14,
                            pv: [ply % 2 === 0 ? "7g7f" : "3c3d"],
                        },
                    ],
                };
                ply += 1;
            }
            record.doc.layers = ais.map(({ id, name, nnueSha256 }) => ({
                id,
                spec: {
                    version: 2,
                    engine: { kind: "builtin" },
                    rules: { variant: "standard" },
                    evaluation: {
                        nnueSha256,
                        fvScale: null,
                        progressSha256: null,
                        layerStacks: null,
                    },
                },
                display: { label: name, nnueName: name },
                results,
            }));
            await request(store.put(record));
            db.close();
        },
        { studyId: id, ais },
    );
    await page.reload();
    await page.locator("#study-tab-graph, [data-move-list-header]").first().waitFor();
}

/** 100 手の棋譜を貼って研究ノートを作り、保存が済むまで待つ */
async function openLongStudy(page: Page): Promise<void> {
    await page.evaluate(() => {
        localStorage.setItem("shogi:studyReadMode", '"stop"');
        // 配布 AI の一覧を読めると既定の AI がダウンロードの要るものになり、確認の画面で止まる
        localStorage.setItem(
            "shogi:analysisNnueSelection",
            JSON.stringify({ presetKey: null, nnueId: null }),
        );
    });
    await page.locator("main form textarea").first().fill(LONG_KIFU);
    await page.locator("main form button[type=submit]").first().click();
    await page.waitForURL(/\/studies\/[^/]+$/);
    await page.locator("#study-tab-moves, [data-move-list-header]").first().waitFor();
    // 保存が済んでから書き足す
    await page.waitForFunction(
        (id) =>
            new Promise<boolean>((resolve) => {
                const opening = indexedDB.open("ramu-studies");
                opening.onsuccess = () => {
                    const db = opening.result;
                    const reading = db.transaction("docs").objectStore("docs").get(id);
                    reading.onsuccess = () => {
                        db.close();
                        resolve(reading.result !== undefined);
                    };
                };
            }),
        new URL(page.url()).pathname.split("/").at(-1) ?? "",
    );
}

/** 2 つの AI の結果があるノートを開き、1 つのときとグラフの欄の見出しの高さが変わらないことを確かめる */
async function openStudyWithTwoAis(page: Page): Promise<void> {
    await openLongStudy(page);
    const headerHeight = () =>
        page
            .locator("section", {
                has: page.locator('[data-usage-action="study.full_analysis_open"]:visible'),
            })
            .last()
            .locator("> :first-child")
            .evaluate((header) => header.getBoundingClientRect().height);
    await addStudyResults(page, [BUILTIN_AI]);
    const before = await headerHeight();
    await addStudyResults(page, [BUILTIN_AI, LONG_NAME_AI]);
    await page.getByText(LONG_NAME_AI.name).first().waitFor();
    expect(await headerHeight()).toBeCloseTo(before, 0);
    // 一覧の読み上げ用の文字がスクロール枠を抜けると、画面の下に空白が続く
    expect(
        await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    ).toBeLessThanOrEqual(0);
}

/** 疑問手と悪手のあるノートで全体の解析を始め、進み具合と「止める」が出ている状態にする */
async function openStudyWhileAnalyzing(page: Page): Promise<void> {
    await openLongStudy(page);
    await addStudyResults(page, [BUILTIN_AI]);
    const graphTab = page.locator("#study-tab-graph");
    if (await graphTab.isVisible()) {
        await graphTab.click();
        // グラフの下で、見直す手の 1 行目が送らなくても丸ごと見える
        await expect(page.locator("#study-tabpanel ol button").first()).toBeInViewport({
            ratio: 0.99,
        });
    }
    const start = page.locator('[data-usage-action="study.full_analysis_open"]:visible');
    await start.waitFor();
    await page.locator('[data-usage-action="study.retry_mistakes"]:visible').waitFor();
    const card = await page.locator("section", { has: start }).last().elementHandle();
    if (!card) throw new Error("評価値グラフの欄がありません");
    await page.evaluate(() => document.fonts.ready);
    const height = () => card.evaluate((section) => section.getBoundingClientRect().height);
    const before = await height();
    await start.click();
    // 1 局面の時間を選ぶボタン (短い順) の後に、局面の数を書いた開始のボタンが並ぶ。いちばん長い時間で
    // 100 局面を読ませ、測り終えるまで解析を続かせる
    const buttons = page.getByRole("dialog").locator("button", { hasText: /\d/ });
    await buttons.nth(-2).click();
    await buttons.last().click();
    await card.waitForSelector("output");
    // 一覧の読み上げ用の文字がスクロール枠を抜けると、画面の下に空白が続く
    expect(
        await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    ).toBeLessThanOrEqual(0);
    // 見出しの段数が変わると、下の欄まで動く
    expect(await height()).toBeCloseTo(before, 0);
    expect(
        await card.evaluate((section) => {
            const { right } = section.getBoundingClientRect();
            return Array.from(section.querySelectorAll("button"))
                .filter((button) => button.getBoundingClientRect().right > right)
                .map((button) => button.textContent);
        }),
    ).toEqual([]);
    // 読み方のボタンには理由を出す透明なボタンを重ねているので、この欄の中だけを比べる
    await card.evaluate((section) => section.setAttribute("data-layout-check", ""));
    expect(await findTextOverlaps(page, "[data-layout-check]")).toEqual([]);
}

const SAMPLE_BOOK = "/book?book=sample&opening=kakugawari";
/** 定跡の画面の、盤の横か下 (スマホでは上に重なる) の欄。横長では 1180 の幅がいちばん狭い */
const PANEL = "main section";
/** 横に並ぶ棋譜の欄を除いた、開いた欄の見出し */
const PANEL_TITLE = `${PANEL} h2[tabindex]`;
const PANEL_WIDTHS = WIDTHS.filter(({ name }) => name !== "1280");
/** 開いた定跡で、候補手が出るまで待つ */
const bookReady = (page: Page) =>
    page.locator("[data-book-candidate]").first().waitFor({ timeout: 40_000 });

/** 付属の定跡に無い局面で終わる棋譜を貼り、末端で似た局面の札を出す */
async function openSimilarPositions(page: Page): Promise<void> {
    const moves =
        "7g7f 8c8d 7i6h 3c3d 6h7g 7a6b 5g5f 5c5d 3i4h 3a4b 4i5h 4a3b 6g6f 5a4a 5h6g 7c7d 6i7h 6a5b 5i6i 4a3a";
    await page.evaluate((kifu) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", kifu);
        document.body.dispatchEvent(
            new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
        );
    }, `startpos moves ${moves}`);
    // 渡した棋譜は、候補手がある最後の局面で開く
    await page.waitForURL(/[?&]given=/);
    await page.keyboard.press("End");
    // 低い画面では、入る分の札だけが出る
    await page.locator(`${PANEL} button:has([data-cell])`).nth(1).waitFor();
}

/** ツリーにして、2 つの手の、最善の続きの全部を開く */
async function openBookTree(page: Page): Promise<void> {
    // 棋譜 (スマホだけ)・表・ツリーの順に並ぶ
    await page.locator(`${PANEL}:has([data-book-candidate]) [aria-pressed]`).last().click();
    // 上の行を先に開くと、低い画面では下の行が見える所の外へ出る
    for (const row of [1, 0]) {
        const opened = page.locator("[data-book-row]").nth(row);
        await opened.locator("[data-book-ahead]").click();
        await opened.locator(".grid").waitFor();
    }
    // 下の行が、空いた所へ動き終わるまで待つ
    await page.evaluate(() =>
        Promise.all(document.getAnimations().map((animation) => animation.finished)),
    );
}

/** 足した手の欄で、平手の初手 3 つを `.db` から読み込む */
async function addBookMoves(page: Page): Promise<void> {
    const chooserOpened = page.waitForEvent("filechooser");
    // まだ 1 手も足していないときは、説明の下に、検討するボタンと読み込むボタンが並ぶ
    await page.locator(`${PANEL} p:not(.sr-only) + div button`).nth(1).click();
    const chooser = await chooserOpened;
    const start = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const rows = ["9i9h none -150 20 1", "1i1h none -200 20 1", "9g9f none -20 20 1"];
    await chooser.setFiles({
        name: "added.db",
        mimeType: "application/octet-stream",
        buffer: Buffer.from(["#YANEURAOU-DB2016 1.00", `sfen ${start}`, ...rows, ""].join("\n")),
    });
    // 読み込んだ手の行が出る
    await page.locator(`${PANEL}:has(h2[tabindex]) li button`).first().waitFor();
}

/** 手を足してから新しい定跡を書き出し、保存するか開くかを選ぶ所まで進める */
async function exportBook(page: Page): Promise<void> {
    await addBookMoves(page);
    await page.locator('[data-usage-action="book.export"]').click();
    // できたことを読み上げる
    await page.locator(`${PANEL} [role=status]:not(:empty)`).waitFor({ state: "attached" });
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
    {
        name: "play",
        path: "/play",
        public: true,
        // 相手の選択欄の文は配布 AI の一覧 (manifest) を読んでから決まるので、読み終えてから測る。
        // 読む前は、選んでいる AI の代わりの項目 1 つだけが preset: の値で並ぶ
        ready: (page) =>
            page.waitForFunction(
                () =>
                    document.querySelectorAll('#play-setup-opponent option[value^="preset:"]')
                        .length > 1,
            ),
    },
    {
        name: "nnue",
        path: "/nnue",
        public: true,
        ready: (page) => page.locator("main li").first().waitFor(),
    },
    {
        name: "bookOpen",
        path: "/book",
        public: true,
        ready: (page) => page.locator('main li [data-usage-action="book.open"]').first().waitFor(),
        checkTextOverlaps: true,
        extraWidths: [
            { name: "768", width: 768, height: 950 },
            { name: "360", width: 360, height: 640 },
        ],
    },
    {
        name: "book",
        path: SAMPLE_BOOK,
        public: true,
        ready: bookReady,
        checkTextOverlaps: true,
        extraWidths: [
            { name: "768", width: 768, height: 950 },
            { name: "360", width: 360, height: 640 },
        ],
    },
    {
        name: "bookTree",
        path: SAMPLE_BOOK,
        public: true,
        ready: bookReady,
        act: openBookTree,
        checkTextOverlaps: { within: PANEL },
        extraWidths: [
            { name: "768", width: 768, height: 950 },
            { name: "360", width: 360, height: 640 },
        ],
    },
    {
        name: "bookSimilar",
        path: SAMPLE_BOOK,
        public: true,
        ready: bookReady,
        act: openSimilarPositions,
        widths: PANEL_WIDTHS,
        checkTextOverlaps: true,
    },
    {
        name: "bookAdded",
        path: `${SAMPLE_BOOK}&view=added`,
        public: true,
        ready: (page) => page.locator(PANEL_TITLE).waitFor({ timeout: 40_000 }),
        act: addBookMoves,
        widths: PANEL_WIDTHS,
        checkTextOverlaps: { within: PANEL },
    },
    {
        name: "bookExport",
        path: `${SAMPLE_BOOK}&view=added`,
        public: true,
        ready: (page) => page.locator(PANEL_TITLE).waitFor({ timeout: 40_000 }),
        act: exportBook,
        widths: PANEL_WIDTHS,
        checkTextOverlaps: { within: PANEL },
    },
    {
        name: "bookCut",
        path: `${SAMPLE_BOOK}&view=cut`,
        public: true,
        // 切り出した後の局面数を数え終えると、押せるようになる
        ready: (page) =>
            page
                .locator('[data-usage-action="book.cut"]:enabled')
                .first()
                .waitFor({ timeout: 40_000 }),
        widths: PANEL_WIDTHS,
        checkTextOverlaps: { within: PANEL },
    },
    { name: "privacy", path: "/privacy", public: true, ready: mainReady },
    {
        name: "studies",
        path: "/studies",
        public: false,
        // 一覧の読み込みが終わってから撮る (読み込み中の表示を撮らない)
        ready: (page) => page.locator("main textarea").first().waitFor(),
    },
    {
        name: "tsume",
        path: "/tsume",
        public: true,
        ready: (page) => page.locator("main [data-square] img").first().waitFor(),
    },
    { name: "online", path: "/online", public: false, ready: mainReady },
    { name: "auth", path: "/auth", public: false, ready: mainReady },
    { name: "viewer", path: "/rshogi-viewer", public: true, ready: mainReady },
    { name: "publicGames", path: "/public/games", public: true, ready: mainReady },
    { name: "games", path: "/games", public: false, ready: mainReady },
    { name: "newStudy", path: "/studies/new", public: false, ready: mainReady },
    {
        name: "studyImport",
        path: `/studies/import#v=1&name=${encodeURIComponent(IMPORT_NAME)}&kif=${IMPORT_KIF}`,
        public: false,
        // 棋譜を読み終えると、名前の欄と保存のボタンが出る
        ready: (page) => page.locator("#import-study-title").waitFor(),
    },
    {
        name: "createRoom",
        path: "/online/create",
        public: false,
        ready: (page) => page.locator("#player-name").waitFor(),
    },
    {
        name: "study",
        path: "/studies",
        public: false,
        ready: (page) => page.locator("main textarea").first().waitFor(),
        act: openStudyWithVariations,
        checkTextOverlaps: true,
        // 棋譜の欄がいちばん狭くなる、PC の配置に切り替わる幅と、スマホの狭い幅も見る
        extraWidths: [
            { name: "768", width: 768, height: 1024 },
            { name: "375", width: 375, height: 812 },
            { name: "360", width: 360, height: 780 },
        ],
    },
    {
        name: "studyAnalyzing",
        path: "/studies",
        public: false,
        ready: (page) => page.locator("main textarea").first().waitFor(),
        act: openStudyWhileAnalyzing,
        // 解析を動かして時間がかかるので、文の長い 2 言語だけで確かめる
        locales: ["ja", "en"],
        extraWidths: [
            { name: "1024", width: 1024, height: 1000 },
            { name: "360", width: 360, height: 640 },
        ],
    },
    {
        name: "studyTwoAis",
        path: "/studies",
        public: false,
        ready: (page) => page.locator("main textarea").first().waitFor(),
        act: openStudyWithTwoAis,
        locales: ["en"],
        // 比べる配置は PC の幅だけにある
        widths: [{ name: "1280", width: 1280, height: 800 }],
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
        // 拡大・縮小 (transform) された箱は、描かれた大きさに合わせて内側を測る
        const innerBox = (el: HTMLElement) => {
            const box = el.getBoundingClientRect();
            const scaleX = el.offsetWidth > 0 ? box.width / el.offsetWidth : 1;
            const scaleY = el.offsetHeight > 0 ? box.height / el.offsetHeight : 1;
            return {
                left: box.left + el.clientLeft * scaleX,
                top: box.top + el.clientTop * scaleY,
                right: box.left + (el.clientLeft + el.clientWidth) * scaleX,
                bottom: box.top + (el.clientTop + el.clientHeight) * scaleY,
            };
        };
        for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
            // 読み上げだけの文 (sr-only) は 1px の箱に収めて隠しているので数えない
            if (el.getClientRects().length === 0 || el.clientWidth <= 1) continue;
            const style = getComputedStyle(el);
            const clipX = hides(style.overflowX);
            const clipY = hides(style.overflowY);
            // 省略記号 (…) で切る作りの文字は、デザインの意図として数えない
            if ((!clipX && !clipY) || style.textOverflow === "ellipsis") continue;
            // 隠す箱の内側に、子の要素も含めて文字がはみ出していないか (装飾のはみ出しは数えない)
            const inner = innerBox(el);
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let overflow = 0;
            let clippedText = "";
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (!node.textContent?.trim()) continue;
                // 幅を測るために重ねた、描かれない文字は数えない
                if (
                    node.parentElement &&
                    getComputedStyle(node.parentElement).visibility === "hidden"
                )
                    continue;
                // 中の要素が省略記号で切る文字も同じく数えない
                let skipText = false;
                // 間にある送りの欄などで見えない部分は、この箱が切ったのではないので除いて測る
                const clippers: { at: HTMLElement; x: boolean; y: boolean }[] = [];
                for (let at = node.parentElement; at && at !== el; at = at.parentElement) {
                    const atStyle = getComputedStyle(at);
                    // 読み上げ専用の子の文字も、親からたどると矩形を持つ。表示に戻ったものは測る。
                    const screenReaderOnly =
                        at.classList.contains("sr-only") &&
                        at.clientWidth <= 1 &&
                        at.clientHeight <= 1 &&
                        atStyle.clipPath === "inset(50%)";
                    if (atStyle.textOverflow === "ellipsis" || screenReaderOnly) {
                        skipText = true;
                        break;
                    }
                    const x = atStyle.overflowX !== "visible";
                    const y = atStyle.overflowY !== "visible";
                    if (x || y) clippers.push({ at, x, y });
                }
                if (skipText) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                for (const textRect of Array.from(range.getClientRects())) {
                    const rect = { ...textRect.toJSON() } as {
                        left: number;
                        top: number;
                        right: number;
                        bottom: number;
                    };
                    // overflow-x: clip などは片方の軸だけを切るので、軸ごとに切り詰める
                    for (const clipper of clippers) {
                        const clip = innerBox(clipper.at);
                        if (clipper.x) {
                            rect.left = Math.max(rect.left, clip.left);
                            rect.right = Math.min(rect.right, clip.right);
                        }
                        if (clipper.y) {
                            rect.top = Math.max(rect.top, clip.top);
                            rect.bottom = Math.min(rect.bottom, clip.bottom);
                        }
                    }
                    if (rect.right - rect.left <= 0 || rect.bottom - rect.top <= 0) continue;
                    // 入る分だけを出す並び (次の行へ折り返した分を隠す) では、丸ごと隠れた文字を数えない
                    if (style.flexWrap === "wrap" && clipY && rect.top >= inner.bottom - 1)
                        continue;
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
 * root を渡すと、その中のボタンだけを比べる。
 */
async function findTextOverlaps(page: Page, root = "body"): Promise<Overlap[]> {
    return page.evaluate((rootSelector) => {
        interface Box {
            left: number;
            top: number;
            right: number;
            bottom: number;
        }
        const overlaps: Overlap[] = [];
        const scope = document.querySelector(rootSelector);
        if (!scope) return overlaps;
        // 送りの欄やはみ出しを隠す祖先に切られた部分を除いた、画面に描かれる範囲
        const visiblePart = (rect: Box, from: Element | null): Box | null => {
            const out = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
            for (let at = from; at && at !== document.documentElement; at = at.parentElement) {
                const style = getComputedStyle(at);
                const clip = at.getBoundingClientRect();
                // 拡大・縮小 (transform) された箱は、描かれた大きさに合わせて内側を測る
                const scaleX =
                    at instanceof HTMLElement && at.offsetWidth > 0
                        ? clip.width / at.offsetWidth
                        : 1;
                const scaleY =
                    at instanceof HTMLElement && at.offsetHeight > 0
                        ? clip.height / at.offsetHeight
                        : 1;
                if (style.overflowX !== "visible") {
                    out.left = Math.max(out.left, clip.left + at.clientLeft * scaleX);
                    out.right = Math.min(
                        out.right,
                        clip.left + (at.clientLeft + at.clientWidth) * scaleX,
                    );
                }
                if (style.overflowY !== "visible") {
                    out.top = Math.max(out.top, clip.top + at.clientTop * scaleY);
                    out.bottom = Math.min(
                        out.bottom,
                        clip.top + (at.clientTop + at.clientHeight) * scaleY,
                    );
                }
            }
            return out.right - out.left > 0 && out.bottom - out.top > 0 ? out : null;
        };
        const buttons = Array.from(scope.querySelectorAll<HTMLElement>("button")).filter(
            (button) =>
                button.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
                visiblePart(button.getBoundingClientRect(), button.parentElement) !== null,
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
                .flatMap((other) => {
                    const rect = visiblePart(other.getBoundingClientRect(), other.parentElement);
                    return rect ? [{ other, rect }] : [];
                });
            const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const text = node.textContent?.trim();
                if (!text) continue;
                // 読み上げだけの文 (sr-only) は描かれない
                const parent = node.parentElement;
                if (parent && parent.getBoundingClientRect().width <= 1) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                for (const textRect of Array.from(range.getClientRects())) {
                    // ボタンの中で省略・切り取りされた部分も除き、描かれている文字だけで比べる
                    const rect = visiblePart(textRect, parent);
                    if (!rect) continue;
                    const out = Math.max(
                        box.left - rect.left,
                        rect.right - box.right,
                        box.top - rect.top,
                        rect.bottom - box.bottom,
                    );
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
    }, root);
}

async function openScreen(
    page: Page,
    screen: Screen,
    locale: Locale,
    baseURL: string,
): Promise<void> {
    // 接頭辞のない公開ページでも Worker は Cookie、次に Accept-Language を参照する。
    // 初訪問時の振り分けではなく、指定した言語の配置を検査する。
    await page.context().addCookies([{ name: "ramu_locale", value: locale, url: baseURL }]);
    await routeApi(page, baseURL);
    const path = screen.public ? localizePath(screen.path, locale) : screen.path;
    await page.goto(path);
    await screen.ready(page);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    if (screen.public) {
        expect(new URL(page.url()).pathname).toBe(new URL(path, baseURL).pathname);
    }
    if (localOnly && screen.name === "nnue") {
        await page
            .locator(`img[src$="${COCO_IMAGE}"]`)
            .first()
            .evaluate((image: HTMLImageElement) => image.decode());
    }
    await screen.act?.(page);
    await page.evaluate(() => document.fonts.ready);
}

for (const screen of SCREENS) {
    for (const locale of screen.locales ?? LOCALES) {
        for (const size of [...(screen.widths ?? WIDTHS), ...(screen.extraWidths ?? [])]) {
            test(`${screen.name} ${locale} ${size.name}`, async ({ page, baseURL }, testInfo) => {
                // 画面で起きた例外 (辞書を読む前の t() など) も失敗にする
                const pageErrors: string[] = [];
                page.on("pageerror", (error) => pageErrors.push(error.message));
                await page.setViewportSize({ width: size.width, height: size.height });
                await openScreen(page, screen, locale, baseURL ?? "");
                await page.screenshot({
                    path: `layout-shots/${testInfo.project.name}/${screen.name}-${locale}-${size.name}.png`,
                    fullPage: true,
                });
                expect(pageErrors).toEqual([]);
                const known = KNOWN_PROBLEMS.filter(
                    (entry) => entry.screen === screen.name && entry.width === size.name,
                );
                const problems = await findLayoutProblems(page);
                const sameSpot = (entry: KnownProblem, problem: Problem) =>
                    entry.kind === problem.kind && entry.element === problem.element;
                const isKnown = (problem: Problem) =>
                    known.some(
                        (entry) =>
                            sameSpot(entry, problem) && problem.overflow <= entry.maxOverflow,
                    );
                expect.soft(problems.filter((problem) => !isKnown(problem))).toEqual([]);
                expect
                    .soft(
                        known.filter(
                            (entry) => !problems.some((problem) => sameSpot(entry, problem)),
                        ),
                        "直った崩れは KNOWN_PROBLEMS から消す",
                    )
                    .toEqual([]);
                const overlaps = screen.checkTextOverlaps;
                if (overlaps) {
                    const root = overlaps === true ? undefined : overlaps.within;
                    expect.soft(await findTextOverlaps(page, root)).toEqual([]);
                }
            });
        }
    }
}

// 折り返すと盤が縮み、縮んだ幅のまま 1 段に戻れなくなるので、幅ごとに開き直して確かめる。
for (const locale of LOCALES) {
    test(`研究ノートの盤の下の操作は PC の幅で 1 段に並ぶ ${locale}`, async ({ page, baseURL }) => {
        await page.setViewportSize({ width: 1920, height: 1080 });
        const study = SCREENS.find((screen) => screen.name === "study") as Screen;
        await openScreen(page, study, locale, baseURL ?? "");
        for (const [width, height] of [
            [1180, 820],
            [1366, 768],
            [1440, 900],
            [1536, 864],
        ]) {
            await page.setViewportSize({ width, height });
            await page.reload();
            const openBook = page.locator('[data-usage-action="study.open_book"]:visible');
            await openBook.waitFor();
            await page.evaluate(() => document.fonts.ready);
            const rows = await openBook.evaluate((button) => {
                const buttons = Array.from(button.parentElement?.querySelectorAll("button") ?? []);
                return new Set(buttons.map((each) => Math.round(each.getBoundingClientRect().top)))
                    .size;
            });
            expect.soft(rows, `幅 ${width}`).toBe(1);
        }
    });
}

// 配備先や開発サーバーを使わず、最初のリクエストで言語が指定されることを確かめる。
test.describe("検査の言語指定", () => {
    const origin = "http://localhost:5291";
    test.use({ baseURL: origin, locale: "en-US", offline: true, serviceWorkers: "block" });

    test("同梱の一覧から COCO の画像を読み込める", async ({ page }) => {
        if (!localOnly) await installLocalLayoutRoutes(page.context(), origin, true);
        await page.route(`${origin}/`, (route) =>
            route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }),
        );
        await page.goto("/");
        const result = await page.evaluate(async () => {
            const manifest = await (await fetch("/nnue/manifest.json")).json();
            const image = new Image();
            image.crossOrigin = "anonymous";
            image.src = manifest.presets.find(
                (p: { presetKey: string }) => p.presetKey === "coco",
            ).iconUrl;
            document.body.append(image);
            await image.decode();
            return { src: image.src, width: image.naturalWidth };
        });
        expect(result.src).toBe(origin + COCO_IMAGE);
        expect(result.width).toBeGreaterThan(0);
    });

    for (const [locale, path] of [
        ["ja", "/play"],
        ["en", "/en/play"],
    ] as const) {
        test(`公開ページ ${locale}`, async ({ page }) => {
            const requests: { url: string; cookie: Locale | null }[] = [];
            await page.context().route("**/*", async (route) => {
                const request = route.request();
                const chosen = readLocaleCookie(await request.headerValue("cookie"));
                requests.push({ url: request.url(), cookie: chosen });
                if (request.url() !== origin + path) return route.abort();
                await route.fulfill({
                    contentType: "text/html",
                    body: `<!doctype html><html lang="${chosen ?? "en"}"><body></body></html>`,
                });
            });
            await openScreen(
                page,
                { name: "fixture", path: "/play", public: true, ready: async () => undefined },
                locale,
                origin,
            );
            expect(requests).toEqual([{ url: origin + path, cookie: locale }]);
        });
    }
});

test("検査そのものが、選択欄の 2px の見切れを数える", async ({ page }) => {
    await page.setContent(
        '<select id="opponent" style="appearance:none;border:0;padding:0;font:16px monospace"><option>Opponent</option></select>',
    );
    await page.locator("select").evaluate((select) => {
        const text = document.createElement("span");
        text.style.font = getComputedStyle(select).font;
        text.textContent = "Opponent";
        document.body.append(text);
        select.style.width = `${Math.round(text.getBoundingClientRect().width) - 2}px`;
        text.remove();
    });
    expect(await findLayoutProblems(page)).toEqual([
        { kind: "clipped", element: "select#opponent", text: "Opponent", overflow: 2 },
    ]);
});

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
        // 書体によらず文字は 1 行収め、その下の装飾だけをはみ出させる。
        decorated.style.cssText = "width:60px;height:1lh;overflow:hidden";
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

test("読み上げ専用の凡例は除き、同じ欄のボタンと表示中の凡例の見切れは数える", async ({ page }) => {
    await page.setContent(`
        <style>
            fieldset { position: relative; width: 100px; min-width: 0; height: 44px; padding: 0; overflow: hidden }
            legend { position: absolute; left: -4px; top: 6px; padding: 0; white-space: nowrap }
            .sr-only { width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%) }
            button { position: absolute; left: 8px; top: 8px; white-space: nowrap }
        </style>
        <fieldset><legend class="sr-only">Search mode</legend><button>Mate</button></fieldset>
    `);
    expect(await findLayoutProblems(page)).toEqual([]);
    await page.locator("button").evaluate((button) => {
        button.textContent = "A visible button label that overflows";
    });
    expect((await findLayoutProblems(page)).map((p) => p.text)).toEqual([
        "A visible button label that overflows",
    ]);
    await page.addStyleTag({
        content: ".sr-only { width: auto; height: auto; clip-path: none } button { display: none }",
    });
    expect((await findLayoutProblems(page)).map((p) => p.text)).toEqual(["Search mode"]);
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
        row.id = "overlap-check";
        row.append(wide, next, truncated);
        document.body.prepend(row);
    });
    const overlaps = await findTextOverlaps(page, "#overlap-check");
    expect(overlaps.map((overlap) => overlap.button)).toEqual([
        "Overflowing",
        "Overflowing / next",
    ]);
});

test("検査そのものが、送りの欄で見えない文字は数えず、外の箱に切られた送りの欄の文字は数える", async ({
    page,
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.locator("main nav a").first().waitFor();
    await page.evaluate(() => {
        const line = (text: string) => {
            const div = document.createElement("div");
            div.style.cssText = "height:20px;white-space:nowrap";
            div.textContent = text;
            return div;
        };
        const card = document.createElement("div");
        card.style.cssText = "width:100px;height:40px;overflow:hidden";
        const list = document.createElement("div");
        list.style.cssText = "height:40px;overflow-y:auto";
        list.append(line("one"), line("two"), line("scrolled out"));
        card.append(list);
        const narrow = document.createElement("div");
        narrow.style.cssText = "width:100px;height:40px;overflow:hidden";
        const wide = document.createElement("div");
        wide.style.cssText = "width:240px;height:40px;overflow-y:auto";
        wide.append(line("cut by the narrow box on the right"));
        narrow.append(wide);
        document.body.append(card, narrow);
    });
    const problems = await findLayoutProblems(page);
    expect(problems.map((problem) => problem.text)).toEqual(["cut by the narrow box on the right"]);
});
