import { createBookError, rethrow } from "./errors";
import type { RequestOptions } from "./host";
import type { Input, Kind, Output } from "./protocol";
import type { AdditionsRow } from "./storage";
import type { AddedGroup, AddedStep, Additions, AdditionsState } from "./types";

/** 伝え直しで解き直す局面数の上限。 */
const PREVIEW_LIMIT = 4000;
/** 足せる手の数の上限。ファイルに保存した足した手を、読み戻せる数に合わせる。 */
const MAX_MOVES = 10_000;
/** 足した手の `.db` として読む大きさの上限。 */
const IMPORT_BYTES = 64 << 20;

/** Worker に重ねるもの。`values` は伝え直した値で、まだ無ければ空。 */
export interface Overlay {
    steps: AddedStep[];
    values: string;
}

export interface AdditionsParts {
    /** 保存するファイルの名前。 */
    fileName: string;
    ask<K extends Kind>(
        role: "front" | "back",
        kind: K,
        input: Input<K>,
        options?: RequestOptions<K>,
    ): Promise<Output<K>>;
    /** 3 つの役の Worker に重ね直す。`steps` が変わっていなければ値だけを渡す。 */
    broadcast(overlay: Overlay, changed: { steps: boolean }): void;
    load(): Promise<Omit<AdditionsRow, "id"> | undefined>;
    save(row: Omit<AdditionsRow, "id">): Promise<void>;
    /** ほかの定跡の足した手。 */
    groupsOf(bookId: string): Promise<AddedGroup[]>;
    isWritable(): boolean;
    publish(state: AdditionsState): void;
}

export const NO_ADDITIONS: AdditionsState = {
    groups: [],
    moves: 0,
    values: "same",
    changedPositions: null,
    saved: true,
    savedToFileAt: null,
};

export const createId = () =>
    [...crypto.getRandomValues(new Uint8Array(8))]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");

const stepsOf = (groups: AddedGroup[]) => groups.flatMap(({ steps }) => steps);

/** 同じ局面の同じ手を足し直したものは 1 手と数える。 */
export const countMoves = (groups: AddedGroup[]) =>
    new Set(stepsOf(groups).map(({ sfen, usi }) => `${sfen} ${usi}`)).size;

/** 書き出しに入れたまとまりの印。取り消して戻したまとまりも、入れたかどうかを正しく見分けられる。 */
export const stampOf = (groups: AddedGroup[]) => groups.map(({ id }) => id).join(" ");

export function createAdditions(parts: AdditionsParts) {
    const { ask } = parts;
    let groups: AddedGroup[] = [];
    let overlay: Overlay = { steps: [], values: "" };
    let values: AdditionsState["values"] = "same";
    let changedPositions: number | null = null;
    let saved = true;
    /** 保存してある分を読めたか。読めないまま保存すると、前に足した手を消してしまう。 */
    let loaded = false;
    let savedToFileAt: number | null = null;
    /** 渡したファイルの中身を作った時刻。 */
    const madeAt = new WeakMap<File, number>();
    let clock = 0;
    let queue: Promise<unknown> = Promise.resolve();
    let previewing: AbortController | undefined;
    let settled: Promise<void> = Promise.resolve();

    function publish() {
        parts.publish({
            groups,
            moves: countMoves(groups),
            values,
            changedPositions,
            saved,
            savedToFileAt,
        });
    }

    /** 変更は 1 つずつ行う。 */
    function exclusive<T>(work: () => Promise<T>): Promise<T> {
        const result = queue.then(work);
        queue = result.catch(() => undefined);
        return result;
    }

    function change<T>(work: () => Promise<T>): Promise<T> {
        return exclusive(async () => {
            if (!parts.isWritable()) throw createBookError("readOnly");
            return work();
        });
    }

    /** 端末に保存し、できたかを返す。 */
    const save = async (next: AddedGroup[]) =>
        loaded &&
        (await parts.save({ groups: next, savedToFileAt }).then(
            () => true,
            () => false,
        ));

    async function preview(signal: AbortSignal) {
        try {
            const result = await ask("back", "preview", { limit: PREVIEW_LIMIT }, { signal });
            let first = 0;
            groups = groups.map((group) => {
                const connected = result.connected[first] ?? null;
                first += group.steps.length;
                return { ...group, connected };
            });
            values = result.status;
            changedPositions = result.status === "ready" ? result.changedPositions : null;
            if (result.status === "ready") {
                overlay = { ...overlay, values: result.values };
                parts.broadcast(overlay, { steps: false });
            }
        } catch {
            if (signal.aborted) return;
            values = "skipped";
        }
        publish();
    }

    /** 手を替えた後の状態にして、値の伝え直しを始める。 */
    function replace(next: AddedGroup[]) {
        previewing?.abort();
        groups = next.map((group) => ({ ...group, connected: null }));
        overlay = { steps: stepsOf(groups), values: "" };
        values = groups.length > 0 ? "pending" : "same";
        changedPositions = null;
        parts.broadcast(overlay, { steps: true });
        previewing = new AbortController();
        settled = groups.length > 0 ? preview(previewing.signal) : Promise.resolve();
        publish();
    }

    /** `mustSave` なら、端末に保存できないときは替えずに断る。 */
    async function commit(next: AddedGroup[], mustSave = false) {
        const moves = countMoves(next);
        if (moves > MAX_MOVES && moves > countMoves(groups)) throw createBookError("tooLarge");
        // 重ねられない手があれば、ここで断られ、重ねてあるものは変わらない。
        await ask("front", "added", { steps: stepsOf(next) });
        const kept = await save(next);
        if (!kept && mustSave) {
            // 表の Worker に重ねた分を外す。
            replace(groups);
            throw createBookError("notSaved");
        }
        saved = kept;
        replace(next);
    }

    /** 今の時刻。足したことと保存したことの前後が分かるように、同じ時刻を 2 度使わない。 */
    function nextTime() {
        const latest = Math.max(clock, savedToFileAt ?? 0, ...groups.map(({ addedAt }) => addedAt));
        clock = Math.max(Date.now(), latest + 1);
        return clock;
    }

    async function check(steps: AddedStep[]): Promise<AddedStep[]> {
        const checked = await Promise.all(
            steps.map(async (step) => {
                const integers = [step.value ?? 0, step.depth, step.ply].every(
                    Number.isSafeInteger,
                );
                if (!integers) throw createBookError("badRequest");
                const line = { start: step.sfen, startPly: step.ply, moves: [step.usi] };
                const { positions, brokenAt } = await ask("front", "line", { line, extend: 0 });
                const [from, to] = positions;
                if (brokenAt !== null || !from || !to) throw createBookError("badRequest");
                return { step: { ...step, sfen: from.sfen }, next: to.sfen };
            }),
        );
        const continues = checked.every(
            ({ step, next }, i) => step.value !== null || checked[i + 1]?.step.sfen === next,
        );
        if (checked.length === 0 || !continues) throw createBookError("badRequest");
        return checked.map(({ step }) => step);
    }

    const api: Additions = {
        add: (steps, line) =>
            change(async () => {
                const group: AddedGroup = {
                    id: createId(),
                    addedAt: nextTime(),
                    steps: await check(steps),
                    line,
                    connected: null,
                };
                await commit([...groups, group]);
                return groups.find(({ id }) => id === group.id) ?? group;
            }),
        remove: (id) =>
            change(async () => {
                const removed = groups.find((group) => group.id === id);
                if (!removed) throw createBookError("badRequest");
                await commit(groups.filter((group) => group !== removed));
                return removed;
            }),
        restore: (restored) =>
            change(async () => {
                const present = new Set(groups.map(({ id }) => id));
                const missing = restored.filter(({ id }) => !present.has(id));
                if (missing.length === 0) return;
                await commit([...groups, ...missing].sort((a, b) => a.addedAt - b.addedAt));
            }),
        clear: () =>
            change(async () => {
                const cleared = groups;
                if (cleared.length > 0) await commit([]);
                return cleared;
            }),
        toFile: () =>
            exclusive(async () => {
                await settled;
                const steps = await Promise.all(
                    overlay.steps.map(async (step) => {
                        if (step.value !== null) return step;
                        const { moves } = await ask("front", "position", { sfen: step.sfen });
                        const value = moves.find(({ usi }) => usi === step.usi)?.value ?? 0;
                        return { ...step, value };
                    }),
                );
                const bytes = await ask("front", "writeAdded", { steps });
                const file = new File([bytes], parts.fileName);
                madeAt.set(file, nextTime());
                return file;
            }),
        keptFile: (file) =>
            exclusive(async () => {
                savedToFileAt = Math.max(savedToFileAt ?? 0, madeAt.get(file) ?? 0);
                if (parts.isWritable()) saved = await save(groups);
                publish();
            }),
        importFile: (file) =>
            change(async () => {
                if (file.size > IMPORT_BYTES) throw createBookError("tooLarge");
                const bytes = new Uint8Array(await file.arrayBuffer().catch(rethrow));
                const steps = await ask("front", "readAdded", { bytes });
                if (steps.length === 0) return 0;
                const group: AddedGroup = {
                    id: createId(),
                    addedAt: nextTime(),
                    steps: steps.sort((a, b) => a.ply - b.ply),
                    line: null,
                    connected: null,
                };
                await commit([...groups, group]);
                return countMoves([group]);
            }),
        inherit: (fromBookId, after) =>
            change(async () => {
                const skipped = new Set([
                    ...(after?.split(" ") ?? []),
                    ...groups.map(({ id }) => id),
                ]);
                const source = await parts.groupsOf(fromBookId);
                const inherited = source.filter(({ id }) => !skipped.has(id));
                if (inherited.length === 0) return 0;
                await commit([...groups, ...inherited], true);
                return countMoves(inherited);
            }),
    };

    return {
        api,
        overlay: () => overlay,
        groups: () => groups,
        /** 端末に保存してある分を読み直す。変更が進んでいれば、それが終わってから読む。 */
        reload: () =>
            exclusive(async () => {
                try {
                    const row = await parts.load();
                    loaded = true;
                    saved = true;
                    savedToFileAt = row?.savedToFileAt ?? null;
                    replace(row?.groups ?? []);
                } catch {
                    loaded = false;
                    saved = false;
                    publish();
                }
            }),
        /** 値の伝え直しが終わるまで待つ。待つ間に手が替われば、替わった後の分も待つ。 */
        async settle() {
            let waited: Promise<void> | undefined;
            while (waited !== settled) {
                waited = settled;
                await waited;
            }
        },
        /** 進んでいる変更と保存が終わるまで待つ。 */
        idle: () => queue,
        close: () => previewing?.abort(),
    };
}
