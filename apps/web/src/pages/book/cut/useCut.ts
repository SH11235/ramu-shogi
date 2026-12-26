import { type BookSource, type CutRequest, isBookError, type OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { useEffect, useRef, useState } from "react";
import { cutName } from "../export/command";
import { saveFailureOf, saveFailureText } from "../export/saveFailure";
import { chooseDestination } from "../export/saveFile";
import { useBookViewer } from "../viewer/context";
import { moveNameAt } from "../viewer/values";

interface Cut {
    /** 切り出した定跡。保存と開くのどちらを先にしても、2 度は作らない。 */
    file: File | null;
    /** 保存した場所。ブラウザのダウンロードで渡したときは分からない。 */
    handle: FileSystemFileHandle | null;
    saved: boolean;
    problem: string | null;
}

const NOTHING: Cut = { file: null, handle: null, saved: false, problem: null };

function cutProblem(error: unknown): string {
    const code = isBookError(error) ? error.code : null;
    if (code === "tooLarge") return t("bookPage.cut.tooLarge");
    if (code === "tooLittleMemory") return t("bookPage.cut.memory");
    if (code === "gone" || code === "permission") return t("bookPage.export.failure.unreadable");
    return t("bookPage.cut.failed");
}

/** 切り出した定跡を保存する・開く。`key` が替わったら、前の結果は当てはまらない。 */
export function useCut(request: CutRequest, key: string) {
    const { client, book, line, view, actions } = useBookViewer();
    const [running, setRunning] = useState<AbortController | null>(null);
    const [settled, setSettled] = useState<{ key: string; cut: Cut } | null>(null);
    const cut = settled?.key === key ? settled.cut : NOTHING;
    /** 欄を閉じても続け、終わったら知らせる。 */
    const shown = useRef(false);
    useEffect(() => {
        shown.current = true;
        return () => {
            shown.current = false;
        };
    }, []);

    const at = view.ply - view.line.startPly;
    const move = moveNameAt(line, at, useMoveDisplayNotation());
    // 先後は手数で分かるので、印は名前に入れない。
    const name = cutName(book, view.ply, move.replace(/^[☗☖]/u, ""));

    async function make(signal: AbortSignal): Promise<File> {
        const file = cut.file ?? new File([await book.cut(request, signal)], name);
        setSettled({ key, cut: { ...cut, file, problem: null } });
        return file;
    }

    async function run(work: (signal: AbortSignal) => Promise<Partial<Cut> | null>) {
        const controller = new AbortController();
        const { signal } = controller;
        setSettled({ key, cut: { ...cut, problem: null } });
        setRunning(controller);
        const change = await work(signal).catch((error: unknown) =>
            signal.aborted ? null : { problem: cutProblem(error) },
        );
        setRunning(null);
        if (!change) return;
        setSettled((now) => ({
            key,
            cut: { ...(now?.key === key ? now.cut : NOTHING), ...change },
        }));
        if (!shown.current && change.problem) actions.notify({ message: change.problem });
    }

    const save = () =>
        run(async (signal) => {
            const destination = await chooseDestination(name);
            if (!destination) return null;
            let file: File | null = null;
            try {
                file = await make(signal);
                await destination.write(file, { signal });
            } catch (error) {
                await destination.discard();
                if (!file || signal.aborted) throw error;
                return { problem: saveFailureText(await saveFailureOf(error, file), file.size) };
            }
            if (!shown.current) {
                const { handle } = destination;
                const as = t("bookPage.export.savedAs", { name: handle?.name ?? name });
                actions.notify({ message: as });
            }
            return { handle: destination.handle, saved: true };
        });

    /** 保存していなければ、ブラウザに残してから開く。 */
    async function sourceOf(signal: AbortSignal): Promise<BookSource> {
        const saved = await cut.handle?.getFile().catch(() => null);
        if (saved && cut.handle) return { kind: "file", file: saved, handle: cut.handle };
        const file = await make(signal);
        const before = await client.recent();
        const opened: OpenBook = await client.open({ kind: "file", file });
        try {
            await opened.store(undefined, signal);
            return { kind: "recent", id: opened.id };
        } catch (error) {
            // ファイルの無い行を、一覧に残さない。
            if (!before.some(({ id }) => id === opened.id)) await client.forget(opened.id);
            // ブラウザに残せなくても、開いている間は見られる。
            if (signal.aborted) throw error;
            return { kind: "file", file };
        } finally {
            opened.close();
        }
    }

    const open = () =>
        run(async (signal) => {
            const source = await sourceOf(signal);
            const show = () => {
                actions.setPanel("moves");
                void actions.openBook(source, { keepView: true });
            };
            if (shown.current) show();
            else {
                actions.notify({
                    message: t("bookPage.cut.made"),
                    action: { label: t("bookPage.export.open"), onSelect: show },
                    persistent: true,
                });
            }
            return {};
        });

    return { ...cut, running: running !== null, save, open, cancel: () => running?.abort() };
}
