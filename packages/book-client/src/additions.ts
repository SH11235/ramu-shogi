import { createBookError, rethrow } from "./errors";
import type { RequestOptions } from "./host";
import type { Input, Kind, Output } from "./protocol";
import type { AdditionsRow } from "./storage";
import type { AddedGroup, AddedStep, Additions, AdditionsState, BookLine } from "./types";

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
    unfiledSince: null,
    unkept: false,
};

export const createId = () =>
    [...crypto.getRandomValues(new Uint8Array(8))]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");

const stepsOf = (groups: AddedGroup[]) => groups.flatMap(({ steps }) => steps);

/** 同じ局面の同じ手を足し直したものは 1 手と数える。 */
export const countMoves = (groups: AddedGroup[]) =>
    groups.flatMap(({ used }) => used).filter(Boolean).length;

const idsOf = (groups: AddedGroup[]) => new Set(groups.map(({ id }) => id));

/** 全部のまとまりの手の順に並んだものを、まとまりごとに分ける。 */
function divide<T>(groups: AddedGroup[], all: T[]): T[][] {
    let next = 0;
    return groups.map(({ steps }) => {
        const first = next;
        next += steps.length;
        return all.slice(first, next);
    });
}

/** 使われている手に、利用者のファイルに入っていないものがあるか。 */
const isUnfiled = ({ used, inFile }: AddedGroup) => used.some((isUsed, i) => isUsed && !inFile[i]);

const withFiled = (group: AddedGroup): AddedGroup => ({
    ...group,
    filed: group.inFile.includes(true) && !isUnfiled(group),
});

/** 調べてある状態を外す。定跡の中身が替わったか、調べられなかったときは、前のものを使えない。 */
const unchecked = (groups: AddedGroup[]): AddedGroup[] =>
    groups.map((group) => ({ ...group, status: null }));

/** 端末に残っていたまとまりを、いまの形にする。前の版の足した手には、読みの深さが無い。 */
const asCurrent = (groups: AddedGroup[]): AddedGroup[] =>
    unchecked(groups).map((group) => ({
        ...group,
        steps: group.steps.map((step) => ({ ...step, depth: step.depth ?? 0 })),
    }));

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
    /** 端末の記録にあるまとまり。 */
    let stored = new Set<string>();
    /** 渡したファイルに入れた手。まとまりごとに、`steps` と同じ並び。 */
    const written = new WeakMap<File, Map<string, boolean[]>>();
    let lastOrder = 0;
    let queue: Promise<unknown> = Promise.resolve();
    let previewing: AbortController | undefined;
    /** 進んでいる、手の置き換え。 */
    let replacing: Promise<unknown> = Promise.resolve();
    let settled: Promise<void> = Promise.resolve();

    function publish() {
        const unfiled = groups.filter(isUnfiled);
        const present = idsOf(groups);
        parts.publish({
            groups,
            moves: countMoves(groups),
            values,
            changedPositions,
            saved,
            unfiledSince:
                unfiled.length > 0 ? Math.min(...unfiled.map(({ addedAt }) => addedAt)) : null,
            unkept:
                unfiled.some(({ id }) => !stored.has(id)) ||
                [...stored].some((id) => !present.has(id)),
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
    async function save(next: AddedGroup[]) {
        if (!loaded) return false;
        try {
            await parts.save({ groups: next });
        } catch {
            return false;
        }
        stored = idsOf(next);
        return true;
    }

    /** 表の Worker に重ね、使われる手の印を付ける。重ねられない手があれば断られ、重ねてあるものは変わらない。 */
    async function place(next: AddedGroup[]) {
        const { used } = await ask("front", "added", { steps: stepsOf(next) });
        const divided = divide(next, used);
        return next.map((group, i) => withFiled({ ...group, used: divided[i] ?? [] }));
    }

    async function preview(signal: AbortSignal) {
        try {
            const result = await ask("back", "preview", { limit: PREVIEW_LIMIT }, { signal });
            // 表の Worker には、もう次の手が重なっているかもしれない。替わる前の手の値を、そこへ重ねない。
            await replacing;
            signal.throwIfAborted();
            const statuses = divide(groups, result.steps);
            groups = groups.map((group, i) => ({ ...group, status: statuses[i] ?? null }));
            values = result.status;
            changedPositions = result.status === "ready" ? result.changedPositions : null;
            if (result.status === "ready") overlay = { ...overlay, values: result.values };
        } catch {
            if (signal.aborted) return;
            groups = unchecked(groups);
            values = "skipped";
        }
        // 伝え直せなくても送って、Worker に残っている前の値を外す。
        parts.broadcast(overlay, { steps: false });
        publish();
    }

    /** 手を替えた後の状態にして、値の伝え直しを始める。 */
    function replace(next: AddedGroup[]) {
        previewing?.abort();
        groups = next;
        overlay = { steps: stepsOf(groups), values: "" };
        values = groups.length > 0 ? "pending" : "same";
        changedPositions = null;
        parts.broadcast(overlay, { steps: true });
        previewing = new AbortController();
        settled = groups.length > 0 ? preview(previewing.signal) : Promise.resolve();
        publish();
    }

    /** 手を置き換える。終わるまで、前の手の値は重ならない。 */
    function duringReplace<T>(work: () => Promise<T>): Promise<T> {
        const result = work();
        replacing = result.catch(() => undefined);
        return result;
    }

    /** `mustSave` なら、端末に保存できないときは替えずに断る。 */
    const commit = (next: AddedGroup[], mustSave = false) =>
        duringReplace(() => commitNow(next, mustSave));
    async function commitNow(next: AddedGroup[], mustSave: boolean) {
        const placed = await place(next);
        const moves = countMoves(placed);
        const isTooLarge = moves > MAX_MOVES && moves > countMoves(groups);
        const isSaved = !isTooLarge && (await save(placed));
        if (isTooLarge || (!isSaved && mustSave)) {
            // 表の Worker に重ねた分を外す。
            replace(groups);
            throw createBookError(isTooLarge ? "tooLarge" : "notSaved");
        }
        saved = isSaved;
        replace(placed);
    }

    function nextOrder() {
        lastOrder += 1;
        return lastOrder;
    }

    /** 新しいまとまりを最後に重ねる。 */
    async function append(steps: AddedStep[], line: BookLine | null) {
        const group: AddedGroup = {
            id: createId(),
            addedAt: Date.now(),
            order: nextOrder(),
            steps,
            line,
            used: steps.map(() => true),
            inFile: steps.map(() => false),
            filed: false,
            status: null,
        };
        await commit([...groups, group]);
        return groups.find(({ id }) => id === group.id) ?? group;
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

    async function settle() {
        let waited: Promise<void> | undefined;
        while (waited !== settled) {
            waited = settled;
            await waited;
        }
    }

    const api: Additions = {
        settle,
        add: (steps, line) => change(async () => append(await check(steps), line)),
        remove: (ids) =>
            change(async () => {
                const removed = groups.filter(({ id }) => ids.includes(id));
                if (removed.length === 0) throw createBookError("badRequest");
                await commit(groups.filter((group) => !removed.includes(group)));
                return removed;
            }),
        restore: (restored) =>
            change(async () => {
                const present = idsOf(groups);
                const missing = restored.filter(({ id }) => !present.has(id));
                if (missing.length === 0) return;
                await commit([...groups, ...missing].sort((a, b) => a.order - b.order));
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
                const steps = groups.flatMap(({ steps, used, status }) =>
                    steps
                        .map((step, i) => ({
                            ...step,
                            value: step.value ?? status?.[i]?.value ?? null,
                        }))
                        .filter((_, i) => used[i]),
                );
                const bytes = await ask("front", "writeAdded", { steps });
                const file = new File([bytes], parts.fileName);
                written.set(file, new Map(groups.map(({ id, used }) => [id, used])));
                return file;
            }),
        keptFile: (file) =>
            exclusive(async () => {
                const inside = written.get(file);
                if (!inside) return;
                groups = groups.map((group) => {
                    const inFile = group.inFile.map(
                        (isIn, i) => isIn || inside.get(group.id)?.[i] === true,
                    );
                    return withFiled({ ...group, inFile });
                });
                if (parts.isWritable()) saved = await save(groups);
                publish();
            }),
        importFile: (file) =>
            change(async () => {
                if (file.size > IMPORT_BYTES) throw createBookError("tooLarge");
                const bytes = new Uint8Array(await file.arrayBuffer().catch(rethrow));
                const steps = await ask("front", "readAdded", { bytes });
                if (steps.length === 0) return 0;
                return countMoves([await append(steps, null)]);
            }),
        inherit: (fromBookId, after) =>
            change(async () => {
                const skipped = new Set([...(after?.split(" ") ?? []), ...idsOf(groups)]);
                const source = await parts.groupsOf(fromBookId);
                const inherited = asCurrent(source.filter(({ id }) => !skipped.has(id))).map(
                    (group) => ({ ...group, order: nextOrder() }),
                );
                if (inherited.length === 0) return 0;
                await commit([...groups, ...inherited], true);
                return countMoves(groups.slice(-inherited.length));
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
                    const kept = asCurrent((await parts.load())?.groups ?? []);
                    loaded = true;
                    saved = true;
                    stored = idsOf(kept);
                    lastOrder = Math.max(lastOrder, ...kept.map(({ order }) => order));
                    // 定跡の中身が替わると、同じ手とみなすものも替わる。
                    await duringReplace(async () => replace(await place(kept).catch(() => kept)));
                } catch {
                    loaded = false;
                    saved = false;
                    publish();
                }
            }),
        /** 進んでいる変更と保存が終わるまで待つ。 */
        idle: () => queue,
        close: () => previewing?.abort(),
    };
}
