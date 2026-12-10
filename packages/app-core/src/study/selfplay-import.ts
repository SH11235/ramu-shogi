/**
 * 連続対局の JSONL（`parseSelfplayJsonl`）の 1 局から研究ノートの文書を作る。
 *
 * 評価値・読み筋・消費時間は `source`（対局時の評価値）に、探索の深さ・ノード数などは
 * その手のコメントに、対局条件（持ち時間・エンジンと USI オプション・終局理由など）は `meta` に入れる。
 */

import type {
    SelfplayJsonlEngine,
    SelfplayJsonlGame,
    SelfplayJsonlMeta,
    SelfplayJsonlMoveInfo,
} from "../game/selfplay-jsonl";
import { createStudyDocumentFromMoves, type StudyImportAnnotation } from "./import";
import type { StudyDocument, StudyMeta, StudyOrigin } from "./types";
import { STUDY_LIMITS } from "./types";

/** `source.kind` に入れる出どころ。 */
export const SELFPLAY_JSONL_SOURCE_KIND = "selfplay_jsonl";

/**
 * 投了以外の終わり方を `termination` に保存する語。保存する文は表示言語によらず日本語に決め、
 * 画面に出すときに訳す。投了は勝ち負け (`result`) と手数で足りるので書かない。
 */
export const SELFPLAY_END_REASON_LABELS = {
    win: "入玉宣言",
    timeout: "時間切れ",
    sennichite: "千日手",
    illegal_move: "反則",
    no_bestmove: "指し手なし",
    max_moves: "最大手数",
    adjudication_draw: "判定で引き分け",
    game_time_limit: "対局時間の上限",
    cancelled: "中止",
    watchdog: "応答なし",
} as const;

export type SelfplayEndReason = keyof typeof SELFPLAY_END_REASON_LABELS;

const selfplayEvent = (gameId: number, sourceName: string | undefined): string =>
    `連続対局 第${gameId}局${sourceName ? `（${sourceName}）` : ""}`;

/** `event` に保存した連続対局の局番号と取り込んだファイルの名前。ほかの文は null */
export function parseSelfplayEvent(value: string): { game: string; source: string | null } | null {
    const match = /^連続対局 第(\S+?)局(?:（(.+)）)?$/.exec(value);
    // 局番号は数を文字にしたもの (`selfplayEvent`) なので、数に戻して同じ文字になるものだけを認める。
    const gameId = match ? Number(match[1]) : Number.NaN;
    if (!match || !Number.isFinite(gameId) || String(gameId) !== match[1]) return null;
    return { game: match[1], source: match[2] ?? null };
}

/**
 * 保存した `termination` のうち画面に出す終局の語。古い取り込みのノートには
 * 「N手で先手の勝ち（投了）」「N手まで（結果の記録なし）」の形で残っているので、括弧の中の語だけにし、
 * 投了と記録なしは出さない (null)。
 */
export function selfplayTerminationReason(value: string): string | null {
    const legacy = /^\d+手(?:で.+?|まで)（(.+)）$/.exec(value);
    if (!legacy) return value;
    const reason = legacy[1];
    return reason === "投了" || reason === "結果の記録なし" ? null : reason;
}

/** `result` に保存する値。引き分けは、ほかの取り込みと同じく「引き分け」と書く。 */
const RESULT_BY_OUTCOME: Record<string, string> = {
    black_win: "WIN_BLACK",
    white_win: "WIN_WHITE",
    draw: "引き分け",
};

const formatInt = (value: number): string => Math.round(value).toLocaleString("en-US");

const secondsText = (ms: number): string => {
    const seconds = ms / 1000;
    return Number.isInteger(seconds) ? `${seconds}` : seconds.toFixed(1);
};

const formatSeconds = (ms: number): string => `${secondsText(ms)}秒`;

/** 1 手の探索の情報を、コメントの 1 行にする（例: `▲base 深さ 31/62・ノード 545,354,529・…`）。 */
export function selfplayMoveComment(info: SelfplayJsonlMoveInfo, turn: "b" | "w"): string {
    const parts: string[] = [];
    if (info.depth !== undefined) {
        parts.push(`深さ ${info.depth}${info.seldepth !== undefined ? `/${info.seldepth}` : ""}`);
    }
    if (info.nodes !== undefined) parts.push(`ノード ${formatInt(info.nodes)}`);
    if (info.nps !== undefined) parts.push(`NPS ${formatInt(info.nps)}`);
    if (info.timeMs !== undefined) parts.push(`探索 ${formatSeconds(info.timeMs)}`);
    if (parts.length === 0) return "";
    const mark = turn === "b" ? "▲" : "△";
    return `${mark}${info.engine ?? ""} ${parts.join("・")}`;
}

/** 片方の持ち時間。値は保存した文の秒数 (`180`、`2.5`) のまま */
export interface SelfplayClock {
    main: string;
    increment: string | null;
    byoyomi: string | null;
}

export type SelfplayTimeControl =
    | { kind: "same"; clock: SelfplayClock }
    | { kind: "bySide"; black: SelfplayClock; white: SelfplayClock };

const clockText = ({ main, increment, byoyomi }: SelfplayClock): string =>
    `${main}秒${increment === null ? "" : `+${increment}秒`}${byoyomi === null ? "" : ` 秒読み${byoyomi}秒`}`;

/** 持ち時間の文の組み立て。取り込みと読み戻しで同じ形にするために共有する */
const timeControlText = (black: SelfplayClock, white: SelfplayClock): string => {
    const blackText = clockText(black);
    const whiteText = clockText(white);
    return blackText === whiteText ? blackText : `先手 ${blackText} / 後手 ${whiteText}`;
};

const timeControlLabel = (settings: SelfplayJsonlMeta["settings"]): string | undefined => {
    // rshogi は 0 の持ち時間を省いて書くので、時計の項目がどれかあれば、無い項目は 0 とみなす。
    // 時計の値がすべて 0（ノード数・深さを固定した対局など）なら、持ち時間は書かない。
    const clockKeys = ["btime", "wtime", "binc", "winc", "byoyomi"];
    if (!clockKeys.some((key) => typeof settings[key] === "number" && settings[key] > 0)) {
        return undefined;
    }
    const btime = typeof settings.btime === "number" ? settings.btime : 0;
    const wtime = typeof settings.wtime === "number" ? settings.wtime : btime;
    const binc = typeof settings.binc === "number" ? settings.binc : 0;
    const winc = typeof settings.winc === "number" ? settings.winc : binc;
    const byoyomi = typeof settings.byoyomi === "number" ? settings.byoyomi : 0;
    const side = (time: number, inc: number): SelfplayClock => ({
        main: secondsText(time),
        increment: inc > 0 ? secondsText(inc) : null,
        byoyomi: byoyomi > 0 ? secondsText(byoyomi) : null,
    });
    return timeControlText(side(btime, binc), side(wtime, winc));
};

const searchSettingsLabel = (settings: SelfplayJsonlMeta["settings"]): string | undefined => {
    const parts: string[] = [];
    if (typeof settings.nodes === "number" && settings.nodes > 0) {
        parts.push(`${settings.nodes.toLocaleString("en-US")} ノード`);
    }
    if (typeof settings.depth === "number" && settings.depth > 0) {
        parts.push(`深さ ${settings.depth}`);
    }
    if (typeof settings.threads === "number") parts.push(`${settings.threads} スレッド`);
    if (typeof settings.hash_mb === "number") parts.push(`ハッシュ ${settings.hash_mb} MB`);
    if (typeof settings.max_moves === "number") parts.push(`最大 ${settings.max_moves} 手`);
    return parts.length > 0 ? parts.join("・") : undefined;
};

const SELFPLAY_CLOCK = /^(\S+?)秒(?:\+(\S+?)秒)?(?: 秒読み(\S+?)秒)?$/;

const parseSelfplayClock = (value: string): SelfplayClock | null => {
    const match = SELFPLAY_CLOCK.exec(value);
    if (!match?.[1]) return null;
    return { main: match[1], increment: match[2] ?? null, byoyomi: match[3] ?? null };
};

/** `secondsText` が書きうる秒数の文か。丸めた `1.0` (999 ms) のように数へ戻すと別の文になるものも認める */
const isSecondsText = (text: string): boolean => {
    const seconds = Number(text);
    if (!Number.isFinite(seconds)) return false;
    return (Number.isInteger(seconds) && String(seconds) === text) || /^-?\d+\.\d$/.test(text);
};

/** 正の時間から書きうる秒数の文か。ごく小さい正の時間は `0` や `0.0` と書かれる */
const isNonNegativeSecondsText = (text: string): boolean =>
    isSecondsText(text) && !text.startsWith("-");

/** `timeControl` に保存した連続対局の持ち時間 (`timeControlLabel` の形)。ほかの文は null */
export function parseSelfplayTimeControl(value: string): SelfplayTimeControl | null {
    const bySide = /^先手 (.+) \/ 後手 (.+)$/.exec(value);
    const black = parseSelfplayClock(bySide?.[1] ?? value);
    const white = bySide?.[2] ? parseSelfplayClock(bySide[2]) : black;
    if (!black || !white || black.byoyomi !== white.byoyomi) return null;
    const clocks = [black, white];
    const valid = clocks.every(
        (clock) =>
            isSecondsText(clock.main) &&
            (clock.increment === null || isNonNegativeSecondsText(clock.increment)) &&
            (clock.byoyomi === null || isNonNegativeSecondsText(clock.byoyomi)),
    );
    // 時計の値がすべて 0 なら取り込みは持ち時間を書かない。
    const anyPositive = clocks.some(
        (clock) =>
            clock.increment !== null ||
            clock.byoyomi !== null ||
            (isNonNegativeSecondsText(clock.main) && clock.main !== "0"),
    );
    // 先後で同じ時計を 1 つにまとめる書き方も取り込みと同じ組み立てで確かめ、手で書いた文を除く。
    if (!valid || !anyPositive || timeControlText(black, white) !== value) return null;
    return bySide ? { kind: "bySide", black, white } : { kind: "same", clock: black };
}

export type SelfplaySearchSetting = {
    kind: "nodes" | "depth" | "threads" | "hashMb" | "maxMoves";
    /** 保存した文の数の書き方のまま (ノード数は `1,000` のように桁区切りつき) */
    value: string;
};

const isPlainNumberText = (text: string): boolean => {
    const value = Number(text);
    return Number.isFinite(value) && String(value) === text;
};

/** 取り込みが書く順の項目と、その値として書きうる文か */
const SELFPLAY_SEARCH_SETTINGS: ReadonlyArray<
    readonly [RegExp, SelfplaySearchSetting["kind"], (text: string) => boolean]
> = [
    [
        /^(\S+) ノード$/,
        "nodes",
        (text) => {
            const nodes = Number(text.replaceAll(",", ""));
            return (
                Number.isFinite(nodes) &&
                !text.startsWith("-") &&
                nodes.toLocaleString("en-US") === text
            );
        },
    ],
    [/^深さ (\S+)$/, "depth", (text) => isPlainNumberText(text) && Number(text) > 0],
    [/^(\S+) スレッド$/, "threads", isPlainNumberText],
    [/^ハッシュ (\S+) MB$/, "hashMb", isPlainNumberText],
    [/^最大 (\S+) 手$/, "maxMoves", isPlainNumberText],
];

/** `searchSettings` に保存した連続対局の探索の条件 (`searchSettingsLabel` の形)。ほかの文は null */
export function parseSelfplaySearchSettings(value: string): SelfplaySearchSetting[] | null {
    const found: SelfplaySearchSetting[] = [];
    let previous = -1;
    for (const part of value.split("・")) {
        const index = SELFPLAY_SEARCH_SETTINGS.findIndex(([pattern, , valid]) => {
            const text = pattern.exec(part)?.[1];
            return text !== undefined && valid(text);
        });
        // 取り込みは各項目を決まった順に 1 度だけ書く。
        if (index <= previous) return null;
        previous = index;
        const [pattern, kind] = SELFPLAY_SEARCH_SETTINGS[index] ?? [];
        const text = pattern?.exec(part)?.[1];
        if (!kind || text === undefined) return null;
        found.push({ kind, value: text });
    }
    return found;
}

const baseName = (path: string | undefined): string | undefined =>
    path?.split(/[\\/]/).filter(Boolean).at(-1);

const engineFor = (
    meta: SelfplayJsonlMeta | undefined,
    label: string | undefined,
): SelfplayJsonlEngine | undefined => {
    if (!meta || !label) return undefined;
    if (meta.black?.label === label) return meta.black;
    if (meta.white?.label === label) return meta.white;
    return undefined;
};

const NO_OPTIONS_DIFF = "なし（両者同じ）";
const NO_OPTIONS = "（なし）";

/** 両エンジンの USI オプションのうち、値の違うもの（`base: X=1 / test: X=2`）。 */
const optionsDiffLabel = (
    a: SelfplayJsonlEngine,
    b: SelfplayJsonlEngine,
): { diff: string; common: string[] } => {
    const toMap = (options: string[]) =>
        new Map(options.map((option) => [option.split("=")[0] ?? option, option] as const));
    const mapA = toMap(a.options);
    const mapB = toMap(b.options);
    const names = [...new Set([...mapA.keys(), ...mapB.keys()])];
    const onlyA: string[] = [];
    const onlyB: string[] = [];
    const common: string[] = [];
    for (const name of names) {
        const optionA = mapA.get(name);
        const optionB = mapB.get(name);
        if (optionA !== undefined && optionA === optionB) {
            common.push(optionA);
            continue;
        }
        if (optionA !== undefined) onlyA.push(optionA);
        if (optionB !== undefined) onlyB.push(optionB);
    }
    const diff =
        onlyA.length + onlyB.length === 0
            ? NO_OPTIONS_DIFF
            : `${a.label ?? "先手"}: ${onlyA.join(", ") || NO_OPTIONS} / ${b.label ?? "後手"}: ${onlyB.join(", ") || NO_OPTIONS}`;
    return { diff, common };
};

/** 片方のエンジンだけの USI オプション。null はそのエンジンだけのオプションが無いこと */
export type SelfplayOptionsDiff =
    | { kind: "none" }
    | { kind: "bySide"; black: string | null; white: string | null };

/**
 * `engineOptionsDiff` に保存した連続対局のオプションの違い (`optionsDiffLabel` の形)。ほかの文は null。
 * エンジンの名前は利用者が付けたもので「 / 」を含みうるので、対局者名 (取り込みでは同じ名前) を手掛かりに分ける。
 */
export function parseSelfplayOptionsDiff(
    value: string,
    blackName: string | undefined,
    whiteName: string | undefined,
): SelfplayOptionsDiff | null {
    if (value === NO_OPTIONS_DIFF) return { kind: "none" };
    if (!blackName || !whiteName) return null;
    const blackPrefix = `${blackName}: `;
    const whitePrefix = ` / ${whiteName}: `;
    // 切り詰めた文は本当の区切りが残っているか分からず、区切りの候補が 2 つ以上あるとオプションの値と
    // 見分けられないので、どちらも保存した文のまま出す。
    if (!value.startsWith(blackPrefix) || value.endsWith("…")) return null;
    const rest = value.slice(blackPrefix.length);
    const split = rest.indexOf(whitePrefix);
    if (split < 0 || split !== rest.lastIndexOf(whitePrefix)) return null;
    const black = rest.slice(0, split);
    const white = rest.slice(split + whitePrefix.length);
    return {
        kind: "bySide",
        black: black === NO_OPTIONS ? null : black,
        white: white === NO_OPTIONS ? null : white,
    };
}

const encoder = new TextEncoder();
const utf8Bytes = (text: string): number => encoder.encode(text).length;

/** 1 局の対局条件と結果を、研究ノートの `meta` にする。 */
export function selfplayGameMeta(
    game: SelfplayJsonlGame,
    meta: SelfplayJsonlMeta | undefined,
    sourceName?: string,
): StudyMeta {
    const out: StudyMeta = {};
    if (game.senteName) out.blackName = game.senteName;
    if (game.goteName) out.whiteName = game.goteName;
    if (meta?.timestamp) out.playedAt = meta.timestamp;
    out.event = selfplayEvent(game.gameId, sourceName);
    if (game.result) {
        const result = RESULT_BY_OUTCOME[game.result.outcome];
        if (result) out.result = result;
        const { reason } = game.result;
        if (reason !== "resign") {
            out.termination = Object.hasOwn(SELFPLAY_END_REASON_LABELS, reason)
                ? SELFPLAY_END_REASON_LABELS[reason as SelfplayEndReason]
                : reason;
        }
    }
    if (meta) {
        const timeControl = timeControlLabel(meta.settings);
        if (timeControl) out.timeControl = timeControl;
        const search = searchSettingsLabel(meta.settings);
        if (search) out.searchSettings = search;
    }
    const sente = engineFor(meta, game.senteName);
    const gote = engineFor(meta, game.goteName);
    const senteEngine = baseName(sente?.path);
    const goteEngine = baseName(gote?.path);
    if (senteEngine) out.blackEngine = senteEngine;
    if (goteEngine) out.whiteEngine = goteEngine;
    if (sente && gote) {
        const { diff, common } = optionsDiffLabel(sente, gote);
        out.engineOptionsDiff = diff;
        if (common.length > 0) out.engineOptions = common.join(", ");
    }
    return fitMetaBytes(out);
}

const metaBytes = (meta: StudyMeta): number => utf8Bytes(JSON.stringify(meta));

/**
 * meta 全体（保存するときの JSON）が上限に収まるよう、長くなりうる USI オプションの項目を
 * 末尾から切り詰める。JSON にすると `\` や `"` が伸びるので、JSON にした大きさで測る。
 */
const fitMetaBytes = (meta: StudyMeta): StudyMeta => {
    const out = { ...meta };
    for (const key of ["engineOptions", "engineOptionsDiff"] as const) {
        const value = out[key];
        if (value === undefined || metaBytes(out) <= STUDY_LIMITS.metaBytes) continue;
        const chars = Array.from(value);
        const withPrefix = (length: number): StudyMeta => ({
            ...out,
            [key]: `${chars.slice(0, length).join("")}…`,
        });
        // 収まる最長の先頭部分を二分探索で探す。
        let low = 0;
        let high = chars.length;
        while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            if (metaBytes(withPrefix(mid)) <= STUDY_LIMITS.metaBytes) low = mid;
            else high = mid - 1;
        }
        const fitted = withPrefix(low);
        if (metaBytes(fitted) <= STUDY_LIMITS.metaBytes) Object.assign(out, fitted);
        else delete out[key];
    }
    return out;
};

interface StudySelfplayImportInput {
    id: string;
    game: SelfplayJsonlGame;
    meta?: SelfplayJsonlMeta;
    origin: StudyOrigin;
    /** 取り込んだファイルの名前など。`event` に添える。 */
    sourceName?: string;
}

/**
 * 連続対局の 1 局から研究ノートの文書を作る。指し手が開始局面から指せるかは
 * `createStudyDocumentFromMoves` と同じく駒の有無までしか見ないので、先に手順を再生して確かめること。
 */
export function createStudyDocumentFromSelfplayGame(
    input: StudySelfplayImportInput,
): StudyDocument {
    const { game } = input;
    const startTurn = game.startSfen.split(/\s+/)[1] === "w" ? "w" : "b";
    const turnOf = (index: number): "b" | "w" =>
        (index % 2 === 0) === (startTurn === "b") ? "b" : "w";
    const annotations = game.infos.map((info): StudyImportAnnotation | null => {
        const score =
            info.mate !== undefined
                ? { kind: "mate" as const, winner: info.mate.winner, plies: info.mate.plies }
                : info.evalCp !== undefined
                  ? { kind: "cp" as const, value: info.evalCp }
                  : null;
        if (score === null && info.pv === undefined && info.elapsedMs === undefined) return null;
        return { score, pv: info.pv ?? null, elapsedMs: info.elapsedMs ?? null };
    });
    const comments = game.infos.map((info, index) => selfplayMoveComment(info, turnOf(index)));
    const names =
        game.senteName && game.goteName ? `${game.senteName} 対 ${game.goteName}` : "連続対局";
    return createStudyDocumentFromMoves({
        id: input.id,
        title: `${names}（第${game.gameId}局）`,
        origin: input.origin,
        startSfen: game.startSfen,
        moves: game.moves,
        annotations,
        comments,
        sourceKind: SELFPLAY_JSONL_SOURCE_KIND,
        meta: selfplayGameMeta(game, input.meta, input.sourceName),
    });
}
