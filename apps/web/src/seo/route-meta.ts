// 公開ページの名前と説明。Worker が初期 HTML に書き込み、画面はタブの名前に使う。
// React・DOM・import.meta.env に触れない（Worker のバンドルからも読むため）。

const SITE_NAME = "ラム将棋";
export const SITE_ORIGIN = "https://ramu-shogi.sh11235.com";
const HOME_TITLE = "ラム将棋 - ブラウザで AI と指せる無料の将棋アプリ";

interface RouteLink {
    path: string;
    label: string;
}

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

const MAIN_LINKS: readonly RouteLink[] = [
    { path: "/play", label: "AI と対局" },
    { path: "/book-viewer", label: "定跡ビュアー" },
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
        heading: "ブラウザだけで、AI と指す・調べる。",
        description:
            "ブラウザだけで AI と将棋を指し、棋譜を調べられる将棋アプリ。インストール不要で、対局・検討・観戦ができます。",
        paragraphs: [
            "NNUE エンジンがブラウザ内で動きます。インストールも GUI の設定も不要です。",
            "AI と対局: 内蔵の NNUE エンジンと指す。強さと持ち時間を選べる。ログイン不要。",
            "研究ノート: 棋譜を AI で解析。平手の盤から指しての検討も。読みと変化を残せる。",
            "オンライン対局: 部屋を作り、招待リンクで人と指す。名前を入れるだけで参加できる。",
            "観戦: 進行中のエンジン対局をリアルタイムで見る。終局した棋譜も再生できる。",
        ],
        links: MAIN_LINKS,
    },
    {
        path: "/play",
        label: "AI と対局",
        heading: "AI と対局",
        description:
            "ブラウザ内で動く NNUE エンジンと将棋を指す。強さと持ち時間を選べ、ログインは不要です。",
        paragraphs: [
            "内蔵の NNUE エンジンと指します。強さと持ち時間を選べます。ログインは不要です。",
            "思考はサーバーではなく、お使いの端末のブラウザ内で行います。",
        ],
        links: linksExcept("/play"),
    },
    {
        path: "/book-viewer",
        label: "定跡ビュアー",
        heading: "定跡ビュアー",
        description:
            "やねうら王形式の定跡ファイルを読み込み、平手からたどる木と盤で、指し手と評価値を見る。",
        paragraphs: [
            "やねうら王形式の定跡ファイル（.db / .txt）を読み込み、平手からたどる木と盤で見ます。",
            "局面ごとに定跡の指し手と評価値・深さ・採択数を一覧できます。",
        ],
        links: linksExcept("/book-viewer"),
    },
    {
        path: "/rshogi-viewer",
        label: "rshogi viewer",
        heading: "rshogi 対局一覧",
        description:
            "rshogi の CSA サーバーで指されているエンジン対局を、リアルタイムで観戦し、終局した棋譜を再生する。",
        paragraphs: [
            "進行中のエンジン対局をリアルタイムで見られます。終局した棋譜も再生できます。",
        ],
        links: [
            ...linksExcept("/rshogi-viewer"),
            { path: "/rshogi-viewer/players", label: "レーティング" },
        ],
    },
    {
        path: "/rshogi-viewer/players",
        label: "レーティング",
        heading: "rshogi のレーティング",
        description: "rshogi の CSA サーバーで対局したエンジンの順位・勝敗・勝率。",
        paragraphs: ["rshogi の CSA サーバーで対局したエンジンの順位・勝敗・勝率を一覧します。"],
        links: [{ path: "/rshogi-viewer", label: "rshogi 対局一覧" }, ...linksExcept("")],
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
