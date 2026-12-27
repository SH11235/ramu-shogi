import { type BookSource, type CutRequest, type CutResult, isBookError } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { confirmDialog } from "../../../components/AppDialogs";
import { cutName } from "../export/command";
import { saveFailureOf, saveFailureText } from "../export/saveFailure";
import { canChooseDestination, chooseDestination, type Destination } from "../export/saveFile";
import { isOutdated } from "../outdated";
import type { BookView } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { largeShare } from "./conditions";

/** 選び替えている間、条件ごとに切り出し始めないように待つ。 */
const DELAY = 200;

export interface CutTarget {
    /** 同じものが切り出される間は変わらない印。 */
    key: string;
    request: CutRequest;
    view: BookView;
    /** 起点の局面と、そこへ進んだ手の名前。 */
    at: ViewerPosition;
    move: string;
}

interface CutProblem {
    text: string;
    /** 条件を狭める・読み込み直す。無ければ、同じことをやり直せる。 */
    next?: "narrow" | "reload";
}

interface Cut {
    key: string;
    /** 切り出している間に見つけた局面の数。 */
    found: number;
    result: CutResult | null;
    /** 元に近い大きさになってもよいと確かめた。 */
    agreed: boolean;
    /** できたが、保存先はもう一度押さないと選べない。 */
    ready: boolean;
    /** 保存した場所。 */
    handle: FileSystemFileHandle | null;
    /** ブラウザのダウンロードで渡した。保存できたかは分からない。 */
    downloaded: boolean;
    problem: CutProblem | null;
}

const nothing = (key: string): Cut => ({
    key,
    found: 0,
    result: null,
    agreed: false,
    ready: false,
    handle: null,
    downloaded: false,
    problem: null,
});

async function cutProblem(error: unknown): Promise<CutProblem> {
    const code = isBookError(error) ? error.code : "crashed";
    if (code === "tooLarge") return { text: t("bookPage.cut.tooLarge"), next: "narrow" };
    if (code === "tooLittleMemory") return { text: t("bookPage.cut.memory"), next: "narrow" };
    if (code === "gone" || code === "permission")
        return { text: t("bookPage.export.failure.unreadable") };
    if (code === "crashed" && (await isOutdated()))
        return { text: t("bookPage.viewer.outdated"), next: "reload" };
    return { text: t("bookPage.cut.failed") };
}

const unknownPosition = (): CutProblem => ({ text: t("bookPage.cut.unknown"), next: "narrow" });

const stopped = (signal: AbortSignal) =>
    new Promise<null>((resolve) => {
        signal.addEventListener("abort", () => resolve(null), { once: true });
    });

/**
 * 欄を開いたときから切り出しておき、保存する・開くのどちらにも同じ結果を使う。
 * `now` の印が替わったら前のを止めるが、押した後は、盤を進めても欄を閉じても続ける。
 */
export function useCut(now: CutTarget) {
    const { client, book, state, actions } = useBookViewer();
    /** 保存先を選び始めたら、書き終えるまで止められない。 */
    const [running, setRunning] = useState<{ target: CutTarget; stop?: () => void } | null>(null);
    const [settled, setSettled] = useState(() => nothing(now.key));
    const [last, setLast] = useState<CutResult | null>(null);
    const target = running?.target ?? now;
    const { key, request, view } = target;
    const isUnknown = target.at.known === false;
    const kept = settled.key === key ? settled : nothing(key);
    const cut = isUnknown ? { ...kept, problem: unknownPosition() } : kept;
    const { startPly, moves } = view.line;
    const from = { ...view.line, moves: moves.slice(0, view.ply - startPly) };
    // 先後は手数で分かるので、印は名前に入れない。
    const name = cutName(book, from, target.move.replace(/^[☗☖]/u, ""));

    const making = useRef<{ made: Promise<CutResult | null>; stop(): void }>(undefined);
    const pressed = useRef(false);
    /** 欄に出ている切り出しの印。閉じていれば null。 */
    const shown = useRef<string>(null);
    useEffect(() => {
        shown.current = now.key;
        return () => {
            shown.current = null;
        };
    }, [now.key]);

    const patch = (change: Partial<Cut>) =>
        setSettled((old) => ({ ...(old.key === key ? old : nothing(key)), ...change }));

    function fail(problem: CutProblem) {
        patch({ problem });
        if (shown.current === key) return;
        const reload = {
            label: t("bookPage.viewer.reload"),
            onSelect: () => location.reload(),
        };
        const outdated = problem.next === "reload";
        actions.notify({
            message: problem.text,
            action: outdated ? reload : undefined,
            persistent: outdated,
        });
    }

    /** 切り出す。できなければ、理由を出して null。 */
    async function make(signal: AbortSignal): Promise<CutResult | null> {
        patch({ found: 0, problem: null });
        try {
            const onProgress = (found: number) => {
                if (!signal.aborted) patch({ found });
            };
            const { file, positions } = await book.cut(request, { signal, onProgress });
            const result = { file: new File([file], name), positions };
            patch({ result });
            setLast(result);
            if (positions > 0) return result;
            fail(unknownPosition());
        } catch (error) {
            if (signal.aborted) return null;
            making.current = undefined;
            fail(await cutProblem(error));
        }
        return null;
    }

    function start(delay: number) {
        const controller = new AbortController();
        const { signal } = controller;
        const made = new Promise<CutResult | null>((resolve) => {
            setTimeout(() => resolve(signal.aborted ? null : make(signal)), delay);
        });
        making.current = { made, stop: () => controller.abort() };
        return made;
    }

    const begin = useEffectEvent(() => {
        if (!cut.result && !isUnknown) start(DELAY);
    });
    useEffect(() => {
        begin();
        return () => {
            if (!pressed.current) making.current?.stop();
        };
    }, [key, isUnknown]);

    /** 切り出した定跡。元に近い大きさなら確かめ、やめたら null。 */
    async function agreedCut(signal: AbortSignal, actionLabel: string): Promise<CutResult | null> {
        // 前に失敗していたら、やり直す。
        const made = cut.result ?? making.current?.made ?? start(0);
        const result = await Promise.race([made, stopped(signal)]);
        if (!result || cut.agreed) return result;
        const share = largeShare(result, { positions: state.positions, bytes: book.bytes });
        const agreed =
            !share ||
            (await confirmDialog({
                title: t("bookPage.cut.percent", { n: share }),
                actionLabel,
                cancelLabel: t("bookPage.cut.cancel"),
            }));
        patch({ agreed });
        return agreed ? result : null;
    }

    async function run(work: (signal: AbortSignal) => Promise<void>) {
        const controller = new AbortController();
        pressed.current = true;
        setRunning({ target, stop: () => controller.abort() });
        patch({ problem: null, ready: false });
        try {
            await work(controller.signal);
        } catch (error) {
            if (!controller.signal.aborted) fail(await cutProblem(error));
        }
        pressed.current = false;
        setRunning(null);
    }

    async function write(file: File) {
        let destination: Destination | null = null;
        try {
            destination = await chooseDestination(file.name);
            if (!destination) return;
            await destination.write(file);
        } catch (error) {
            await destination?.discard();
            return fail({ text: saveFailureText(await saveFailureOf(error, file), file.size) });
        }
        const { handle } = destination;
        patch({ handle, downloaded: handle === null });
        if (shown.current === key) return;
        actions.notify({
            message: handle
                ? t("bookPage.export.savedAs", { name: handle.name })
                : t("bookPage.export.downloadStarted"),
        });
    }

    const save = (label: string) =>
        run(async (signal) => {
            const file = (await agreedCut(signal, label))?.file;
            if (!file) return;
            if (shown.current !== key) {
                // 欄を閉じた後に、保存先を選ぶ画面をいきなり出さない。
                return actions.notify({
                    message: t("bookPage.cut.made"),
                    action: { label, onSelect: () => void write(file) },
                    persistent: true,
                });
            }
            if (!canChooseDestination()) return patch({ ready: true });
            setRunning({ target });
            await write(file);
        });

    /** 保存していなければ、ブラウザに残してから開く。 */
    async function sourceOf(signal: AbortSignal, label: string): Promise<BookSource | null> {
        const { handle } = cut;
        const saved = await handle?.getFile().catch(() => null);
        if (signal.aborted) return null;
        if (saved && handle) return { kind: "file", file: saved, handle };
        const result = await agreedCut(signal, label);
        if (!result) return null;
        const { file } = result;
        const before = await client.recent();
        const opened = await client.open({ kind: "file", file });
        try {
            await opened.store(undefined, signal);
            return { kind: "recent", id: opened.id };
        } catch (error) {
            // ファイルの無い行を、一覧に残さない。
            const known = before.some(({ id }) => id === opened.id);
            const row = (await client.recent()).find(({ id }) => id === opened.id);
            if (!known && row && !row.stored && row.addedMoves === 0) {
                await client.forget(row.id, row);
            }
            // ブラウザに残せなくても、開いている間は見られる。
            if (signal.aborted) throw error;
            return { kind: "file", file };
        } finally {
            opened.close();
        }
    }

    const open = (label: string) =>
        run(async (signal) => {
            const source = await sourceOf(signal, label);
            if (!source || signal.aborted) return;
            const show = () => {
                actions.setPanel("moves");
                void actions.openBook(source, { view: { ...view, panel: "moves" } });
            };
            if (shown.current !== null) return show();
            actions.notify({
                message: t("bookPage.cut.made"),
                action: { label: t("bookPage.export.open"), onSelect: show },
                persistent: true,
            });
        });

    return { ...cut, target, last, running: running !== null, save, open, cancel: running?.stop };
}
