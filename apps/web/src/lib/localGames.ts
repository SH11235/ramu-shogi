/**
 * 端末に残す対局の記録（`/play` で指した対局）。
 *
 * 1 局を 1 つの localStorage の値に置く。1 手ごとに書き換えるのはその対局の値だけなので、別のタブで
 * 指している対局を巻き戻さない。どのタブが指している最中かは Web Locks で見分ける（タブを閉じたり
 * 再読み込みしたりすると自動で外れるので、終わらせ損ねた印が残らない）。
 */

import { type PlayRecord, parsePlayRecord } from "@shogi/ui/record/play";

const KEY_PREFIX = "ramu-local-game:";
const SCHEMA_VERSION = 1;
/** 残しておく対局の数（新しい順）。 */
export const MAX_LOCAL_GAMES = 50;
const CHANGE_EVENT = "ramu-local-games";

export interface LocalGame {
    record: PlayRecord;
    updatedAt: number;
    /** この対局から作った研究ノートと、作ったときの指し手 */
    study?: { id: string; moves: string };
}

const keyOf = (id: string): string => `${KEY_PREFIX}${id}`;

const isGameKey = (key: string | null): key is string => key?.startsWith(KEY_PREFIX) === true;

function gameKeys(): string[] {
    try {
        return Object.keys(window.localStorage).filter(isGameKey);
    } catch {
        return [];
    }
}

const isStudyLink = (value: unknown): value is NonNullable<LocalGame["study"]> =>
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "moves" in value &&
    typeof value.moves === "string";

function readKey(key: string): LocalGame | null {
    try {
        const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
        if (typeof parsed !== "object" || parsed === null) return null;
        const { v, record, updatedAt, study } = parsed as Record<string, unknown>;
        if (v !== SCHEMA_VERSION || typeof updatedAt !== "number") return null;
        const valid = parsePlayRecord(record);
        if (!valid || keyOf(valid.id) !== key) return null;
        return {
            record: valid,
            updatedAt,
            ...(isStudyLink(study) ? { study } : {}),
        };
    } catch {
        return null;
    }
}

/** 残してある対局（新しい順）。読めない値は飛ばす。 */
export function listLocalGames(): LocalGame[] {
    return gameKeys()
        .map(readKey)
        .filter((game) => game !== null)
        .sort((a, b) => b.updatedAt - a.updatedAt);
}

export const readLocalGame = (id: string): LocalGame | null => readKey(keyOf(id));

export const notifyLocalGames = (): void => {
    window.dispatchEvent(new Event(CHANGE_EVENT));
};

/** 残している対局が、このタブか別のタブで変わったら呼ぶ。 */
export function subscribeLocalGames(listener: () => void): () => void {
    const onStorage = (event: StorageEvent) => {
        if (event.key === null || isGameKey(event.key)) listener();
    };
    window.addEventListener(CHANGE_EVENT, listener);
    window.addEventListener("storage", onStorage);
    return () => {
        window.removeEventListener(CHANGE_EVENT, listener);
        window.removeEventListener("storage", onStorage);
    };
}

/**
 * 容量が足りないときに譲る順。読めない値を先に、続けて終えた対局、指しかけの対局を古い順に。
 * 終えた対局は結果を見終えているが、指しかけを消すと続きを指せなくなるので、指しかけを後にする。
 */
function evictionOrder(keepKey: string): string[] {
    return gameKeys()
        .filter((key) => key !== keepKey)
        .map((key) => {
            const game = readKey(key);
            return {
                key,
                updatedAt: game?.updatedAt ?? 0,
                unfinished: game?.record.result === null,
            };
        })
        .sort((a, b) => Number(a.unfinished) - Number(b.unfinished) || a.updatedAt - b.updatedAt)
        .map(({ key }) => key);
}

/** 容量が足りないときに譲る、古い対局の数。ほかの機能の保存で埋まっているなら、全部消しても入らない。 */
const MAX_QUOTA_EVICTIONS = 5;

const isQuotaError = (error: unknown): boolean =>
    error instanceof DOMException &&
    (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");

function write(game: LocalGame): boolean {
    const key = keyOf(game.record.id);
    const evicted: [string, string][] = [];
    try {
        const storage = window.localStorage;
        const evict = (candidate: string) => {
            evicted.push([candidate, storage.getItem(candidate) ?? ""]);
            storage.removeItem(candidate);
        };
        const value = JSON.stringify({ v: SCHEMA_VERSION, ...game });
        for (let spared = 0; ; spared++) {
            try {
                storage.setItem(key, value);
                return true;
            } catch (error) {
                const oldest = evictionOrder(key).at(0);
                if (!isQuotaError(error) || !oldest || spared === MAX_QUOTA_EVICTIONS) throw error;
                evict(oldest);
            }
        }
    } catch {
        // 残せなかったのに過去の対局だけ失わないよう、譲らせた分を戻す。
        try {
            for (const [candidate, value] of evicted) window.localStorage.setItem(candidate, value);
        } catch {
            // 別のタブが空いた場所を使ったときは戻せない。
        }
        return false;
    } finally {
        notifyLocalGames();
    }
}

/** 対局の記録を残す。残せなかったら false。 */
export function saveLocalGame(record: PlayRecord): boolean {
    const previous = readLocalGame(record.id);
    const saved = write({ ...previous, record, updatedAt: Date.now() });
    if (saved && gameKeys().length > MAX_LOCAL_GAMES) void trimToLimit();
    return saved;
}

/** 数の上限を超えた分を、終えたかどうかによらず古い順に消す。どこかのタブで対局中のものは残す。 */
async function trimToLimit(): Promise<void> {
    const playing = await localGamesInPlay();
    const keys = gameKeys();
    const excess = keys.length - MAX_LOCAL_GAMES;
    if (excess <= 0) return;
    const oldest = keys
        .filter((key) => !playing.has(key.slice(KEY_PREFIX.length)))
        .map((key) => ({ key, updatedAt: readKey(key)?.updatedAt ?? 0 }))
        .sort((a, b) => a.updatedAt - b.updatedAt)
        .slice(0, excess);
    for (const { key } of oldest) window.localStorage.removeItem(key);
    notifyLocalGames();
}

const movesText = (record: PlayRecord): string => record.moves.map(({ usi }) => usi).join(" ");

export function setLocalGameStudy(record: PlayRecord, studyId: string): void {
    const game = readLocalGame(record.id);
    if (game) write({ ...game, study: { id: studyId, moves: movesText(record) } });
}

/** この対局のいまの指し手から作った研究ノート。作った後に指し進めていれば undefined。 */
export const localGameStudyId = ({ record, study }: LocalGame): string | undefined =>
    study?.moves === movesText(record) ? study.id : undefined;

export function removeLocalGame(id: string): void {
    try {
        window.localStorage.removeItem(keyOf(id));
    } catch {
        // 保存領域が使えないなら、一覧にも出ていない。
    }
    notifyLocalGames();
}

/** 続きから指せる対局。最後に指した対局が指しかけのときだけ（終えた対局の後に、古い指しかけを勧めない）。 */
export function latestUnfinishedGame(): LocalGame | null {
    const latest = listLocalGames().at(0);
    return latest && latest.record.result === null ? latest : null;
}

export type ReleaseLocalGame = () => Promise<void>;

/**
 * この対局を、このタブで指している印を付ける。別のタブが指していれば null。
 * 戻り値を呼ぶと印を外し、外れたら解決する。Web Locks の無い環境では、いつも付けられたことにする。
 */
export function claimLocalGame(id: string): Promise<ReleaseLocalGame | null> {
    const unlocked: ReleaseLocalGame = async () => {};
    if (!navigator.locks) return Promise.resolve(unlocked);
    return new Promise((resolve) => {
        let end = () => {};
        const held = new Promise<void>((done) => {
            end = done;
        });
        const request = navigator.locks
            .request(keyOf(id), { ifAvailable: true }, (lock) => {
                if (!lock) {
                    resolve(null);
                    return;
                }
                resolve(() => {
                    end();
                    return request;
                });
                return held;
            })
            .catch(() => resolve(unlocked));
    });
}

/** いまどこかのタブが指している対局の ID。 */
export async function localGamesInPlay(): Promise<ReadonlySet<string>> {
    try {
        const state = await navigator.locks?.query();
        return new Set(
            (state?.held ?? []).flatMap(({ name }) =>
                name?.startsWith(KEY_PREFIX) ? [name.slice(KEY_PREFIX.length)] : [],
            ),
        );
    } catch {
        return new Set();
    }
}

const RESUME_KEY = "ramu-resume-game";

/** 一覧で選んだ対局の続きを、次に開く対局画面で始める（同じタブだけ）。 */
export function requestResume(id: string): void {
    try {
        window.sessionStorage.setItem(RESUME_KEY, id);
    } catch {
        // 置けなければ、対局画面で最後の指しかけを選べる。
    }
}

export function readResumeRequest(): string | null {
    try {
        return window.sessionStorage.getItem(RESUME_KEY);
    } catch {
        return null;
    }
}

export function clearResumeRequest(): void {
    try {
        window.sessionStorage.removeItem(RESUME_KEY);
    } catch {
        // 消せないなら、置けてもいない。
    }
}
