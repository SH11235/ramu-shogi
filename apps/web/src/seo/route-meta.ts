// 公開ページの名前と説明。Worker が初期 HTML に書き込み、画面はタブの名前に使う。
// React・DOM・import.meta.env に触れない（Worker のバンドルからも読むため）。
// 文は訳文の ID で持ち、表示言語の Translator で引く。

import { type Locale, localizePath, type SimpleMessageId, type Translator } from "@shogi/i18n";
import { type PageFrame, PUBLIC_LIST_FRAMES } from "../components/pageFrame";

export const SITE_ORIGIN = "https://ramu-shogi.sh11235.com";

interface RouteLinkDef {
    /** サイト内のパス、または外部の URL */
    path: string;
    label: SimpleMessageId;
}

interface RouteLink {
    path: string;
    label: string;
}

interface PublicRouteDef {
    /** 正規のパス。`/` 以外は末尾スラッシュなし、小文字 */
    path: string;
    /** パンくずの末尾と同じ名前。タブの名前になる */
    label: SimpleMessageId;
    heading: SimpleMessageId;
    description: SimpleMessageId;
    /** 一覧の項目 (名前と説明) を段落にするページは、その項目 */
    entries?: readonly HomeEntry[];
    paragraphs: readonly SimpleMessageId[];
    links: readonly RouteLinkDef[];
    /**
     * 画面の本文の枠。画面が渡す `PageContainer` の値と同じにして、起動して画面に置き換わるときに
     * 見出しの場所を変えない (盤の画面は見出しが盤の横に来るので、上端だけを揃える)
     */
    frame: PageFrame;
}

export interface PublicRouteMeta {
    path: string;
    label: string;
    heading: string;
    description: string;
    paragraphs: readonly string[];
    links: readonly RouteLink[];
    frame: PageFrame;
}

export interface HomeEntry {
    path: string;
    label: SimpleMessageId;
    description: SimpleMessageId;
    usageAction: string;
}

const RSHOGI_CSA_CLIENT_DOC: RouteLinkDef = {
    path: "https://github.com/SH11235/rshogi/blob/main/docs/csa-client.md",
    label: "seo.csaClientDoc",
};

export const HOME_FEATURES = [
    {
        path: "/play",
        label: "seo.feature.play.label",
        description: "seo.feature.play.description",
        usageAction: "home.play",
    },
    {
        path: "/online",
        label: "seo.feature.online.label",
        description: "seo.feature.online.description",
        usageAction: "home.online",
    },
    {
        path: "/studies",
        label: "seo.feature.studies.label",
        description: "seo.feature.studies.description",
        usageAction: "home.studies",
    },
    {
        path: "/nnue",
        label: "seo.feature.nnue.label",
        description: "seo.feature.nnue.description",
        usageAction: "home.nnue",
    },
] as const satisfies readonly HomeEntry[];

export const HOME_RECORDS = [
    {
        path: "/games",
        label: "seo.record.games.label",
        description: "seo.record.games.description",
        usageAction: "home.games",
    },
    {
        path: "/rshogi-viewer",
        label: "seo.record.viewer.label",
        description: "seo.record.viewer.description",
        usageAction: "home.viewer",
    },
] as const satisfies readonly HomeEntry[];

const MAIN_LINKS: readonly RouteLinkDef[] = [
    { path: "/play", label: "seo.feature.play.label" },
    { path: "/rshogi-viewer", label: "seo.record.viewer.label" },
    { path: "/public/games", label: "seo.publicGames.label" },
    { path: "/tsume", label: "seo.tsume.label" },
    { path: "/nnue", label: "seo.feature.nnue.label" },
];

const HOME_LINK: RouteLinkDef = { path: "/", label: "seo.homeLink" };

function linksExcept(path: string): readonly RouteLinkDef[] {
    return [HOME_LINK, ...MAIN_LINKS.filter((link) => link.path !== path)];
}

const PUBLIC_ROUTES: readonly PublicRouteDef[] = [
    {
        path: "/",
        frame: {
            width: "wide",
            className: "py-2 sm:px-8 sm:py-4 lg:pt-10 landscape-phone:px-4 landscape-phone:py-2",
        },
        label: "seo.siteName",
        heading: "seo.siteName",
        description: "seo.home.description",
        entries: [...HOME_FEATURES, ...HOME_RECORDS],
        paragraphs: [],
        links: [...HOME_FEATURES, ...HOME_RECORDS, { path: "/tsume", label: "seo.tsume.label" }],
    },
    {
        path: "/play",
        frame: { width: "wide", className: "py-3" },
        label: "seo.feature.play.label",
        heading: "seo.feature.play.label",
        description: "seo.play.description",
        paragraphs: ["seo.play.paragraph1", "seo.play.paragraph2"],
        links: linksExcept("/play"),
    },
    {
        path: "/rshogi-viewer",
        frame: PUBLIC_LIST_FRAMES.viewer,
        label: "seo.record.viewer.label",
        heading: "seo.record.viewer.label",
        description: "seo.viewer.description",
        paragraphs: ["seo.viewer.paragraph1"],
        links: [
            ...linksExcept("/rshogi-viewer"),
            { path: "/rshogi-viewer/players", label: "seo.players.label" },
            RSHOGI_CSA_CLIENT_DOC,
        ],
    },
    {
        path: "/rshogi-viewer/players",
        frame: PUBLIC_LIST_FRAMES.players,
        label: "seo.players.label",
        heading: "seo.players.heading",
        description: "seo.players.description",
        paragraphs: ["seo.players.paragraph1"],
        links: [
            { path: "/rshogi-viewer", label: "seo.record.viewer.label" },
            ...linksExcept("/rshogi-viewer"),
            RSHOGI_CSA_CLIENT_DOC,
        ],
    },
    {
        path: "/public/games",
        frame: PUBLIC_LIST_FRAMES.publicGames,
        label: "seo.publicGames.label",
        heading: "seo.publicGames.label",
        description: "seo.publicGames.description",
        paragraphs: ["seo.publicGames.paragraph1"],
        links: linksExcept("/public/games"),
    },
    {
        path: "/tsume",
        frame: { width: "wide", className: "py-2 sm:py-4 lg:pt-10 landscape-phone:py-2" },
        label: "seo.tsume.label",
        heading: "seo.tsume.label",
        description: "seo.tsume.description",
        paragraphs: ["seo.tsume.paragraph1"],
        links: linksExcept("/tsume"),
    },
    {
        path: "/nnue",
        frame: { width: "wide", className: "gap-2 py-3 page-fill:gap-3 page-fill:py-4" },
        label: "seo.feature.nnue.label",
        heading: "seo.feature.nnue.label",
        description: "seo.nnue.description",
        paragraphs: ["seo.nnue.paragraph1"],
        links: linksExcept("/nnue"),
    },
    {
        path: "/privacy",
        frame: { width: "narrow" },
        label: "seo.privacy.label",
        heading: "seo.privacy.label",
        description: "seo.privacy.description",
        paragraphs: ["seo.privacy.paragraph1"],
        links: [HOME_LINK],
    },
];

/** 公開ページの正規のパス。sitemap はこの一覧から作る */
export const PUBLIC_PATHS: readonly string[] = PUBLIC_ROUTES.map((route) => route.path);

/**
 * 画面の本文まで全言語に訳し終えた公開ページ。言語別の URL を hreflang・sitemap に載せ、
 * 検索に出すのはこのページだけ (本文が日本語のままのページを別の言語として載せない)
 */
const LOCALIZED_PATHS: ReadonlySet<string> = new Set(["/", "/tsume"]);

export function isLocalizedPublicPath(pathname: string): boolean {
    const route = findRoute(pathname);
    return route !== null && LOCALIZED_PATHS.has(route.path);
}

/** タブの名前。トップだけはサイトの説明を添えた名前にする */
export function formatDocumentTitle(label: string, tr: Translator): string {
    const siteName = tr.t("seo.siteName");
    return label === siteName
        ? tr.t("seo.homeTitle")
        : tr.t("seo.documentTitle", { label, siteName });
}

/** アプリのルーターに合わせ、大文字・小文字と末尾スラッシュの違いは同じページとみなす */
export function normalizePath(pathname: string): string {
    const lower = pathname.toLowerCase();
    return lower.length > 1 ? lower.replace(/\/+$/, "") || "/" : lower;
}

function findRoute(pathname: string): PublicRouteDef | null {
    const normalized = normalizePath(pathname);
    return PUBLIC_ROUTES.find((route) => route.path === normalized) ?? null;
}

/** 個人の棋譜・研究ノート・対局ルーム。URL を知る人だけが開く前提なので検索に載せない */
const PRIVATE_PATH_PREFIXES = ["/games", "/studies", "/online", "/auth"];

/**
 * 検索に載せない個人の画面か (言語の接頭辞を外したパスで判定する)。
 * 表示言語を利用者ごとに決め、URL に言語の接頭辞を付け直すのはこの画面だけ
 * (検索に載るページの URL は、どの言語の環境で開いても変えない)
 */
export function isPrivatePath(pathname: string): boolean {
    // アプリのルーターは大文字・小文字を区別しないので、比較も揃える
    const lower = pathname.toLowerCase();
    return PRIVATE_PATH_PREFIXES.some(
        (prefix) => lower === prefix || lower.startsWith(`${prefix}/`),
    );
}

/** 検索に出す公開ページか (言語の接頭辞を外したパスで判定する) */
export function isPublicPath(pathname: string): boolean {
    return findRoute(pathname) !== null;
}

/** 言語の接頭辞を外したパスから、その言語の公開ページの名前と説明を作る */
export function resolvePublicRouteMeta(pathname: string, tr: Translator): PublicRouteMeta | null {
    const route = findRoute(pathname);
    if (!route) return null;
    const localizeLink = (link: RouteLinkDef): RouteLink => ({
        path: link.path.startsWith("/") ? localizePath(link.path, tr.locale) : link.path,
        label: tr.t(link.label),
    });
    return {
        path: route.path,
        frame: route.frame,
        label: tr.t(route.label),
        heading: tr.t(route.heading),
        description: tr.t(route.description),
        paragraphs: [
            ...(route.entries ?? []).map((entry) =>
                tr.t("seo.listEntry", {
                    label: tr.t(entry.label),
                    description: tr.t(entry.description),
                }),
            ),
            ...route.paragraphs.map((id) => tr.t(id)),
        ],
        links: route.links.map(localizeLink),
    };
}

export function canonicalUrl(path: string, locale: Locale): string {
    return `${SITE_ORIGIN}${localizePath(path, locale)}`;
}
