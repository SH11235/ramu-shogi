import type {
    AddedGroup,
    BookClient,
    BookSource,
    ExportJob,
    ExportResult,
    OpenBook,
    RecentBook,
} from "@shogi/book-client";
import { outputNames } from "./command";
import { type ExportFailure, failureOf } from "./failure";
import { type ExportStage, exportPercent, stageOf } from "./progress";
import { type SaveFailure, saveFailureOf } from "./saveFailure";
import { chooseDestination } from "./saveFile";

/** 書き出しを始めたときの、足した手のまとまり。 */
type Included = ReadonlySet<string>;

export interface ExportDone {
    kind: "done";
    result: ExportResult;
    /** 書き出しに入れた、足した手の数。 */
    moves: number;
    included: Included;
    /** 保存している途中の割合。 */
    saving: number | null;
    /** 選んだ保存先。 */
    handle: FileSystemFileHandle | null;
    /** ブラウザのダウンロードで渡した。保存できたかは、利用者が確かめるまで分からない。 */
    downloaded: "unsure" | "sure" | null;
    /** ブラウザに残した定跡。 */
    kept: RecentBook | null;
    /** 保存できなかった、またはブラウザに残せなかった理由。 */
    problem: { of: "save" | "keep"; failure: SaveFailure } | null;
}

export type ExportPhase =
    | { kind: "idle" }
    | { kind: "running"; stage: ExportStage; percent: number; moves: number }
    /** `included` が null なら、前に開いたときの書き出し。 */
    | { kind: "failed"; failure: ExportFailure; included: Included | null }
    | ExportDone;

export type ExportStore = ReturnType<typeof createExportStore>;

const IDLE: ExportPhase = { kind: "idle" };

const includedIn = (groups: AddedGroup[]): Included => new Set(groups.map(({ id }) => id));

/** 書き出しを始めてから、足した手が変わっていないか。 */
export const sameMoves = (included: Included, groups: AddedGroup[]) =>
    included.size === groups.length && groups.every(({ id }) => included.has(id));

const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

export function createExportStore(book: OpenBook, client: BookClient) {
    let phase: ExportPhase = IDLE;
    let job: ExportJob | null = null;
    let placing = false;
    let writing: AbortController | null = null;
    const listeners = new Set<() => void>();
    const settledListeners = new Set<(phase: ExportPhase) => void>();

    function set(next: ExportPhase) {
        phase = next;
        for (const listener of [...listeners]) listener();
    }

    function settle(next: ExportPhase) {
        job = null;
        set(next);
        for (const listener of [...settledListeners]) listener(next);
    }

    /** 残さなかった結果のファイルを、端末の中に置いたままにしない。 */
    function discard() {
        if (phase.kind === "done") client.discardExport(phase.result);
    }

    async function start() {
        if (job) return;
        discard();
        const { groups, moves } = book.getState().additions;
        const included = includedIn(groups);
        const started = book.startExport();
        job = started;
        set({ kind: "running", stage: "merge", percent: 0, moves });
        started.onProgress((progress) => {
            if (job !== started || phase.kind !== "running") return;
            const stage = stageOf(progress.phase);
            const percent = exportPercent(progress, phase.percent);
            if (percent === phase.percent && stage === phase.stage) return;
            set({ kind: "running", stage, percent, moves });
        });
        try {
            const result = await started.result;
            if (job !== started) return;
            settle({
                kind: "done",
                result,
                moves,
                included,
                saving: null,
                handle: null,
                downloaded: null,
                kept: null,
                problem: null,
            });
        } catch (error) {
            if (job !== started) return;
            if (isAbort(error)) {
                job = null;
                set(IDLE);
                return;
            }
            const failure = await failureOf(error);
            if (job === started) settle({ kind: "failed", failure, included });
        }
    }

    /** 書き出しと、できた定跡の保存を止め、結果を捨てて、始める前へ戻す。 */
    function cancel() {
        const cancelled = job;
        job = null;
        cancelled?.cancel();
        writing?.abort();
        discard();
        set(IDLE);
    }

    /** 結果の置き場を決める仕事を 1 つずつ行う。書き出し直していたら、後から届いた分は捨てる。 */
    async function place(
        of: "save" | "keep",
        work: (
            result: ExportResult,
            saving: (percent: number) => void,
        ) => Promise<Partial<ExportDone>>,
    ) {
        if (phase.kind !== "done" || placing) return;
        const { result } = phase;
        const patch = (change: Partial<ExportDone>) => {
            if (phase.kind === "done" && phase.result === result) set({ ...phase, ...change });
        };
        placing = true;
        patch({ problem: null });
        try {
            patch(await work(result, (saving) => patch({ saving })));
        } catch (error) {
            patch({ problem: { of, failure: await saveFailureOf(error, result.file) } });
        } finally {
            placing = false;
            patch({ saving: null });
        }
    }

    const save = () =>
        place("save", async ({ file }, saving) => {
            const destination = await chooseDestination(outputNames(book).merged);
            if (!destination) return {};
            const { handle } = destination;
            const controller = new AbortController();
            writing = controller;
            saving(0);
            try {
                await destination.write(file, { signal: controller.signal, onProgress: saving });
            } catch (error) {
                await destination.discard();
                if (controller.signal.aborted) return {};
                throw error;
            } finally {
                writing = null;
            }
            return handle ? { handle } : { downloaded: "unsure" };
        });

    /** ダウンロードで渡したものが保存できていると、利用者が確かめた。 */
    function confirmSaved() {
        if (phase.kind === "done") set({ ...phase, downloaded: "sure" });
    }

    const keep = () =>
        place("keep", async (result) => ({
            kept: await client.keep(result, outputNames(book).merged),
        }));

    /** 書き出した定跡を開くための元。保存した場所から読めなければ、ブラウザに残す。 */
    async function source(): Promise<BookSource | null> {
        if (phase.kind !== "done") return null;
        const { handle, kept } = phase;
        if (handle && !kept) {
            const file = await handle.getFile().catch(() => null);
            if (file) return { kind: "file", file, handle };
        }
        if (!kept) await keep();
        return phase.kind === "done" && phase.kept ? { kind: "recent", id: phase.kept.id } : null;
    }

    /**
     * 書き出しを始めた後に足した手を、書き出した定跡へ写す。写せずに、元の定跡に残った手の数を返す。
     * 足した手は定跡ごとに端末に残るので、画面で開く前に写しておける。
     */
    async function carry(to: BookSource): Promise<number> {
        if (phase.kind !== "done") return 0;
        const { included, result } = phase;
        const { groups, saved } = book.getState().additions;
        const later = groups.filter(({ id }) => !included.has(id));
        if (later.length === 0) return 0;
        try {
            const next = await client.open(to);
            try {
                await next.additions.inherit(book.id, result.stamp);
            } finally {
                next.close();
            }
            return 0;
        } catch {
            // 端末に残っていない手は、離れるときに尋ねる。
            if (!saved) return 0;
            const steps = later.flatMap((group) => group.steps);
            return new Set(steps.map(({ sfen, usi }) => `${sfen} ${usi}`)).size;
        }
    }

    return {
        get: () => phase,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        /** 書き出しが終わったか失敗したとき。中止では呼ばない。 */
        onSettled(listener: (phase: ExportPhase) => void) {
            settledListeners.add(listener);
            return () => void settledListeners.delete(listener);
        },
        start,
        cancel,
        save,
        confirmSaved,
        cancelSave: () => writing?.abort(),
        keep,
        source,
        carry,
        /** 前に開いたときの書き出しが、終わらないまま閉じられていた。 */
        markUnfinished() {
            if (phase.kind !== "idle") return;
            set({ kind: "failed", failure: { code: "unfinished" }, included: null });
        },
    };
}

/** 欄を閉じても、開く前の画面へ離れても、定跡を閉じるまで書き出しを続ける。 */
const stores = new WeakMap<OpenBook, ExportStore>();

/** 書き出しの欄を持つ画面を出したことが無い定跡なら undefined。 */
export const openedStoreOf = (book: OpenBook) => stores.get(book);

export function exportStoreOf(book: OpenBook, client: BookClient): ExportStore {
    const found = stores.get(book);
    if (found) return found;
    const created = createExportStore(book, client);
    stores.set(book, created);
    return created;
}
