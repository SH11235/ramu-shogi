// 利用状況のイベントの送信形式と検証。画面側（送信）と Worker（受信）の両方から使うので、
// 実行環境の API に依存しない純粋な関数だけを置く。

import { isLocale } from "@shogi/i18n";

export const USAGE_EVENTS_PATH = "/usage";
export const USAGE_SCHEMA_VERSION = 1;
export const USAGE_MAX_BODY_BYTES = 2048;

const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

/**
 * 受け付けるルートの型（`apps/web/src/router.tsx` の `path` と一致させる。食い違いはテストで検出する）。
 * 文字の形ではなく完全一致で見るのは、ID 入りの実際の URL が紛れても書き込まないため。
 */
export const USAGE_ROUTES: readonly string[] = [
    "/",
    "/auth",
    "/book",
    "/dog-sounds",
    "/games",
    "/games/$gameId",
    "/games/$gameId/review",
    "/games/local/$localId",
    "/nnue",
    "/online",
    "/online/$roomId",
    "/online/create",
    "/play",
    "/privacy",
    "/public/games",
    "/public/games/$publicId",
    "/rshogi-viewer",
    "/rshogi-viewer/$gameId",
    "/rshogi-viewer/live",
    "/rshogi-viewer/live/$gameId",
    "/rshogi-viewer/players",
    "/rshogi-viewer/players/$playerId",
    "/studies",
    "/studies/$studyId",
    "/studies/import",
    "/studies/new",
    "/tsume",
];

/**
 * 押された回数を数える画面の操作。画面側は要素に `data-usage-action="<ID>"` を付ける
 * （ここに無い ID や、ここにあってどこにも付いていない ID はテストで検出する）。
 * ID は `<画面の領域>.<機能>`。対局の開始・解析の開始など、項目付きのイベントで数えている操作は重ねない。
 */
export const USAGE_UI_ACTIONS: readonly string[] = [
    "home.play",
    "home.online",
    "home.studies",
    "home.book",
    "home.nnue",
    "home.games",
    "home.viewer",
    "home.tsume",
    "tsume.solution",
    "tsume.next",
    "play.undo",
    "play.pause",
    "play.resume",
    "play.resume_saved",
    "play.flip_board",
    "play.open_study",
    "play.open_book",
    "play.change_settings",
    "play.reopen_result",
    "play.turning_point",
    "play.rematch",
    "play.rematch_cancel",
    "play.piece_box",
    "play.edit_undo",
    "play.pass_rights",
    "play.nnue_manager",
    "play.engine_manager",
    "studies.import_toggle",
    "studies.from_viewer",
    "studies.from_my_games",
    "study.read_mode.read",
    "study.read_mode.pass",
    "study.read_mode.mate",
    "study.read_mode.stop",
    "study.full_analysis_open",
    "study.tree_read",
    "study.tree_view",
    "study.back_to_main",
    "study.promote_variation",
    "study.delete_variation",
    "study.comment_toggle",
    "study.flip_board",
    "study.retry_mistakes",
    "study.new_note",
    "study.share",
    "study.analysis_settings",
    "study.book_export",
    "study.play_from_position",
    "study.open_book",
    "study.diagram",
    "study.diagram_copy",
    "study.diagram_save",
    "study.pv_walk",
    "study.pv_add_variation",
    "viewer.search",
    "viewer.search_detail",
    "viewer.load_more",
    "viewer.download_csa",
    "book.open",
    "book.give_kifu",
    "book.give_image",
    "book.similar",
    "book.branch",
    "book.analyze",
    "book.add",
    "book.export",
    "book.cut",
    "nnue.add_file",
    "nnue.upload_account",
    "online.create_open",
    "online.join_by_id",
];

/** 配布 AI 以外の対局相手。`material` は組み込みの駒得 AI、`custom` は利用者が入れた NNUE */
export const USAGE_FIXED_AI_NAMES: readonly string[] = ["material", "custom"];

/** 検証に使う、その時点の値の集合 */
type UsageContext = { aiNames: ReadonlySet<string> };

// 配布をやめた AI でも手元に残っていれば対局できる。その名前は "other" にまとめ、対局の数は残す
const isAi = (value: string, context: UsageContext) => context.aiNames.has(value);
const isHost = (value: string) => value.length <= 253 && HOST.test(value);
const isRoute = (value: string) => USAGE_ROUTES.includes(value);
const isUiAction = (value: string) => USAGE_UI_ACTIONS.includes(value);
const isLanguageTag = (value: string) =>
    /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/.test(value);
const isSkillLevel = (value: string) => /^(1?\d|20)$/.test(value);

/**
 * ブラウザの言語タグを、言語・文字・地域だけの形（`en-US`・`zh-Hant-TW`）に揃える。暦や数字の指定などの
 * 残りの部分は、端末を見分ける手掛かりを増やすだけなので落とす。形が読めなければ undefined
 */
export function normalizeLanguageTag(tag: string | undefined): string | undefined {
    const [primary = "", ...rest] = (tag ?? "").trim().split(/[-_]/);
    if (!/^[a-zA-Z]{2,3}$/.test(primary)) return undefined;
    let normalized = primary.toLowerCase();
    let next = rest[0] ?? "";
    if (/^[a-zA-Z]{4}$/.test(next)) {
        normalized += `-${next.charAt(0).toUpperCase()}${next.slice(1).toLowerCase()}`;
        next = rest[1] ?? "";
    }
    if (/^([a-zA-Z]{2}|\d{3})$/.test(next)) normalized += `-${next.toUpperCase()}`;
    return normalized;
}

/** 失敗のイベントで数える失敗の種類。文面や利用者の入力は送らない */
export const USAGE_FAILURE_KINDS = [
    "engine_init",
    "nnue_download",
    "kifu_load",
    "study_save",
    "online_connect",
] as const;

/**
 * 研究ノートの作成元。`import` は貼り付け・ファイル・URL の棋譜、`manual` は平手から、`note` は別のノートの写し、
 * `game` は保存された対局の記録（自分の対局・オンライン対局・公開された対局）、`viewer` は rshogi の棋譜、
 * `play` は対局画面で指している（指し終えた）棋譜
 */
export const USAGE_STUDY_SOURCES = ["import", "manual", "note", "game", "viewer", "play"] as const;
const oneOf =
    (...values: readonly string[]) =>
    (value: string) =>
        values.includes(value);

type TextField = {
    key: string;
    valid: (value: string, context: UsageContext) => boolean;
    required?: true;
    /** 検証に通らない文字列を、イベントごと捨てずにこの値へ置き換える（元の値は書かない） */
    fallback?: string;
};
// 数値の項目は常に必須（0 と「無い」を集計で区別できないため、省略を認めない）
type NumberField = { key: string; max: number };
type EventSpec = { text: readonly TextField[]; numbers: readonly NumberField[] };

/** 詰将棋のどの問題か。`place` は解いた画面、`day` は今日の問題か過去の問題か */
const TSUME_FIELDS = [
    { key: "length", valid: oneOf("3", "5", "7"), required: true },
    { key: "place", valid: oneOf("home", "tsume"), required: true },
    { key: "day", valid: oneOf("today", "past"), required: true },
] as const satisfies readonly TextField[];

const KIFU_FORMATS = oneOf("kif", "ki2", "csa", "sfen", "usi", "url", "other");

const EVENT_SPECS = {
    page_view: {
        text: [
            { key: "route", valid: isRoute, required: true },
            { key: "referrer", valid: isHost },
            { key: "lang", valid: isLocale, fallback: "other" },
            { key: "browser_lang", valid: isLanguageTag, fallback: "other" },
        ],
        numbers: [],
    },
    match_start: {
        text: [
            { key: "players", valid: oneOf("human_ai", "ai_ai", "human_human"), required: true },
            { key: "ai", valid: isAi, fallback: "other" },
            { key: "time", valid: oneOf("none", "byoyomi", "fischer", "sudden") },
            { key: "start", valid: oneOf("even", "handicap", "position") },
            // AI の強さ（0〜20）。数値の列にしないのは、強さを送る前の行の 0 と区別できなくなるため
            { key: "level", valid: isSkillLevel },
        ],
        numbers: [],
    },
    match_end: {
        text: [
            {
                key: "result",
                valid: oneOf("win", "loss", "draw", "abort", "sente_win", "gote_win"),
                required: true,
            },
            {
                key: "reason",
                valid: oneOf(
                    "checkmate",
                    "resignation",
                    "time_expired",
                    "win_declaration",
                    "repetition",
                    "illegal_move",
                    "abort",
                    "other",
                ),
            },
        ],
        numbers: [
            { key: "plies", max: 10_000 },
            { key: "durationSec", max: 864_000 },
        ],
    },
    hint_request: { text: [], numbers: [] },
    analysis_start: {
        text: [{ key: "kind", valid: oneOf("single", "batch"), required: true }],
        numbers: [],
    },
    study_create: {
        text: [
            { key: "where", valid: oneOf("local", "server"), required: true },
            { key: "import_source", valid: oneOf("hash") },
            { key: "source", valid: oneOf(...USAGE_STUDY_SOURCES) },
        ],
        numbers: [],
    },
    kifu_import: { text: [{ key: "format", valid: KIFU_FORMATS, required: true }], numbers: [] },
    kifu_export: { text: [{ key: "format", valid: KIFU_FORMATS, required: true }], numbers: [] },
    online_room: {
        text: [{ key: "action", valid: oneOf("create", "join"), required: true }],
        numbers: [],
    },
    nnue_download: {
        text: [{ key: "ai", valid: isAi, required: true, fallback: "other" }],
        numbers: [],
    },
    /** その端末で問題に初めて手を付けた。答えを先に見たときは `by` が answer */
    tsume_start: {
        text: [...TSUME_FIELDS, { key: "by", valid: oneOf("move", "answer"), required: true }],
        numbers: [],
    },
    /** その端末で問題を初めて自分で詰ませた。`misses` と `answer` はページを開き直すと数え直す */
    tsume_solved: {
        text: [...TSUME_FIELDS, { key: "answer", valid: oneOf("seen", "unseen"), required: true }],
        numbers: [{ key: "misses", max: 10_000 }],
    },
    ui_action: {
        text: [
            { key: "route", valid: isRoute, required: true },
            { key: "action", valid: isUiAction, required: true },
        ],
        numbers: [],
    },
    failure: {
        text: [{ key: "kind", valid: oneOf(...USAGE_FAILURE_KINDS), required: true }],
        numbers: [],
    },
} as const satisfies Record<string, EventSpec>;

export type UsageEventName = keyof typeof EVENT_SPECS;

type TextFieldsOf<E extends UsageEventName> = (typeof EVENT_SPECS)[E]["text"][number];
type RequiredTextKey<E extends UsageEventName> = Extract<
    TextFieldsOf<E>,
    { required: true }
>["key"];
type OptionalTextKey<E extends UsageEventName> = Exclude<
    TextFieldsOf<E>["key"],
    RequiredTextKey<E>
>;
type NumberKey<E extends UsageEventName> = (typeof EVENT_SPECS)[E]["numbers"][number]["key"];

/** イベントごとに送れる項目。画面側はこの型で送り、Worker の検証と食い違わないようにする */
export type UsageEventProps<E extends UsageEventName> = { [K in RequiredTextKey<E>]: string } & {
    [K in OptionalTextKey<E>]?: string;
} & { [K in NumberKey<E>]: number };

const TOP_LEVEL_KEYS = new Set(["v", "deviceId", "event", "internal", "loggedIn", "props"]);

/** 検証済みのイベント。`texts` と `numbers` はイベントごとの項目の順に並び、無い項目は空文字 */
type ParsedUsageEvent = {
    deviceId: string;
    event: UsageEventName;
    internal: boolean;
    loggedIn: boolean;
    texts: string[];
    numbers: number[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const hasOwn = (record: Record<string, unknown>, key: string) => Object.hasOwn(record, key);

/**
 * 本文 `{ v, deviceId, event, internal?, loggedIn?, props? }` を検証する。`props` に置けるのは
 * イベントごとに決めた項目だけ。知らないイベント・知らない項目・形の違う値が 1 つでもあれば null を返す
 * （どこかの不具合で棋譜や ID などが紛れ込んでも、そのまま書き込まないため）。自由な文字列は受け付けず、
 * AI の名前も `context.aiNames` にあるものだけ。
 */
export function parseUsageEvent(body: unknown, context: UsageContext): ParsedUsageEvent | null {
    if (!isRecord(body) || body.v !== USAGE_SCHEMA_VERSION) return null;
    if (Object.keys(body).some((key) => !TOP_LEVEL_KEYS.has(key))) return null;
    const { deviceId, event, internal, loggedIn } = body;
    if (typeof deviceId !== "string" || !DEVICE_ID.test(deviceId)) return null;
    if (typeof event !== "string" || !hasOwn(EVENT_SPECS, event)) return null;
    if (internal !== undefined && typeof internal !== "boolean") return null;
    if (loggedIn !== undefined && typeof loggedIn !== "boolean") return null;

    const props = body.props === undefined ? {} : body.props;
    if (!isRecord(props)) return null;
    const spec: EventSpec = EVENT_SPECS[event as UsageEventName];
    const known = new Set([...spec.text, ...spec.numbers].map((field) => field.key));
    if (Object.keys(props).some((key) => !known.has(key))) return null;

    const texts: string[] = [];
    for (const field of spec.text) {
        const value = hasOwn(props, field.key) ? props[field.key] : undefined;
        if (value === undefined) {
            if (field.required) return null;
            texts.push("");
            continue;
        }
        if (typeof value !== "string") return null;
        if (field.valid(value, context)) texts.push(value);
        else if (field.fallback !== undefined) texts.push(field.fallback);
        else return null;
    }

    const numbers: number[] = [];
    for (const field of spec.numbers) {
        const value = hasOwn(props, field.key) ? props[field.key] : undefined;
        if (
            typeof value !== "number" ||
            !Number.isInteger(value) ||
            value < 0 ||
            value > field.max
        ) {
            return null;
        }
        numbers.push(value);
    }

    return {
        deviceId,
        event: event as UsageEventName,
        internal: internal === true,
        loggedIn: loggedIn === true,
        texts,
        numbers,
    };
}
