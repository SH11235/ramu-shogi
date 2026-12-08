// 公開ページの名前と説明。Worker が初期 HTML に書き込み、画面はタブの名前に使う。
// React・DOM・import.meta.env に触れない（Worker のバンドルからも読むため）。

const SITE_NAME = "ラム将棋";
export const SITE_ORIGIN = "https://ramu-shogi.sh11235.com";
const HOME_TITLE = "ラム将棋 - ブラウザで AI と指せる無料の将棋アプリ";

interface RouteLink {
    /** サイト内のパス、または外部の URL */
    path: string;
    label: string;
}

const RSHOGI_CSA_CLIENT_DOC = {
    path: "https://github.com/SH11235/rshogi/blob/main/docs/csa-client.md",
    label: "rshogi の CSA クライアント",
};

export interface PublicRouteMeta {
    /** 正規のパス。`/` 以外は末尾スラッシュなし、小文字 */
    path: string;
    /** パンくずの末尾と同じ名前。タブの名前になる */
    label: string;
    heading: string;
    description: string;
    paragraphs: readonly string[];
    links: readonly RouteLink[];
}

export const HOME_FEATURES = [
    {
        path: "/play",
        label: "AI対局",
        description: "強さと持ち時間を選んでAIと指す",
        usageAction: "home.play",
    },
    {
        path: "/online",
        label: "オンライン対局",
        description: "ルームを作るか、招待を受けて対局する",
        usageAction: "home.online",
    },
    {
        path: "/studies",
        label: "研究ノート",
        description: "棋譜を解析し、読み筋や変化を残す",
        usageAction: "home.studies",
    },
    {
        path: "/nnue",
        label: "AI（評価関数）",
        description: "NNUEファイルを追加して、対局・解析に使う",
        usageAction: "home.nnue",
    },
] as const;

export const HOME_RECORDS = [
    {
        path: "/games",
        label: "マイ棋譜",
        description: "アカウントに保存した棋譜",
        usageAction: "home.games",
    },
    {
        path: "/rshogi-viewer",
        label: "観戦",
        description: "エンジン対局の中継と棋譜",
        usageAction: "home.viewer",
    },
] as const;

const MAIN_LINKS: readonly RouteLink[] = [
    { path: "/play", label: "AI対局" },
    { path: "/rshogi-viewer", label: "観戦" },
    { path: "/public/games", label: "公開棋譜" },
    { path: "/nnue", label: "AI（評価関数）" },
];

const HOME_LINK: RouteLink = { path: "/", label: "ラム将棋のトップ" };

function linksExcept(path: string): readonly RouteLink[] {
    return [HOME_LINK, ...MAIN_LINKS.filter((link) => link.path !== path)];
}

export const PUBLIC_ROUTES: readonly PublicRouteMeta[] = [
    {
        path: "/",
        label: SITE_NAME,
        heading: SITE_NAME,
        description:
            "ブラウザでAIや人と将棋を指し、研究ノートに読み筋や変化を残せます。NNUEファイルを追加して、対局や解析に使うAIを選べます。",
        paragraphs: [...HOME_FEATURES, ...HOME_RECORDS].map(
            (entry) => `${entry.label}：${entry.description}`,
        ),
        links: [...HOME_FEATURES, ...HOME_RECORDS],
    },
    {
        path: "/play",
        label: "AI対局",
        heading: "AI対局",
        description:
            "ブラウザ内で動く NNUE エンジンと将棋を指せます。強さと持ち時間を選べ、ログインは不要です。",
        paragraphs: [
            "内蔵の NNUE エンジンと指します。強さと持ち時間を選べます。ログインは不要です。",
            "思考はサーバーではなく、お使いの端末のブラウザ内で行います。",
        ],
        links: linksExcept("/play"),
    },
    {
        path: "/rshogi-viewer",
        label: "観戦",
        heading: "観戦",
        description:
            "rshogi の CSA サーバーで行われているエンジン対局を、リアルタイムで観戦し、終局した対局の棋譜を再生する。",
        paragraphs: [
            "進行中のエンジン対局をリアルタイムで見られます。終局した対局の棋譜も再生できます。",
        ],
        links: [
            ...linksExcept("/rshogi-viewer"),
            { path: "/rshogi-viewer/players", label: "レーティング" },
            RSHOGI_CSA_CLIENT_DOC,
        ],
    },
    {
        path: "/rshogi-viewer/players",
        label: "レーティング",
        heading: "rshogi のレーティング",
        description: "rshogi の CSA サーバーで対局したエンジンの順位・勝敗・勝率。",
        paragraphs: [
            "rshogi の CSA サーバーで対局したエンジンの順位・勝敗・勝率を一覧表示します。",
        ],
        links: [
            { path: "/rshogi-viewer", label: "観戦" },
            ...linksExcept("/rshogi-viewer"),
            RSHOGI_CSA_CLIENT_DOC,
        ],
    },
    {
        path: "/public/games",
        label: "公開棋譜",
        heading: "公開棋譜",
        description: "ラム将棋のユーザーが公開設定にした棋譜の一覧。",
        paragraphs: ["ユーザーが公開設定にした棋譜の一覧です。"],
        links: linksExcept("/public/games"),
    },
    {
        path: "/nnue",
        label: "AI（評価関数）",
        heading: "AI（評価関数）",
        description: "対局の相手や研究の解析に使う NNUE 評価関数を選ぶ。",
        paragraphs: ["対局の相手や研究の解析に使う AI を、ここでそろえます。"],
        links: linksExcept("/nnue"),
    },
    {
        path: "/privacy",
        label: "プライバシーポリシー",
        heading: "プライバシーポリシー",
        description: "ラム将棋が取得する情報と、その利用目的。",
        paragraphs: [
            "Google アカウントでログインする際に取得する情報と、その利用目的を定めています。",
        ],
        links: [HOME_LINK],
    },
];

export function formatDocumentTitle(label: string): string {
    return label === SITE_NAME ? HOME_TITLE : `${label} | ${SITE_NAME}`;
}

/** アプリのルーターに合わせ、大文字・小文字と末尾スラッシュの違いは同じページとみなす */
export function resolvePublicRouteMeta(pathname: string): PublicRouteMeta | null {
    const lower = pathname.toLowerCase();
    const normalized = lower.length > 1 ? lower.replace(/\/+$/, "") || "/" : lower;
    return PUBLIC_ROUTES.find((route) => route.path === normalized) ?? null;
}

export function canonicalUrl(meta: PublicRouteMeta): string {
    return `${SITE_ORIGIN}${meta.path}`;
}
