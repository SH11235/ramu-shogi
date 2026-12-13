import {
    applyUsiMoveStrict,
    type KifuNode,
    openYaneuraOuBook,
    positionToBookKey,
    type YaneuraOuBook,
    YaneuraOuBookError,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useEffect, useRef, useState } from "react";
import type { StudyBookPanelMove, StudyBookPanelState } from "./StudyBookPanel";

type Opened =
    | { kind: "closed" }
    | { kind: "loading"; fileName: string }
    | { kind: "error"; fileName: string; message: string }
    | { kind: "open"; fileName: string; book: YaneuraOuBook };

function openErrorText(failure: unknown): string {
    if (failure instanceof YaneuraOuBookError) {
        if (failure.code === "notBook") return t("study.book.notBookError");
        if (failure.code === "unsorted") return t("study.book.unsortedError");
    }
    return t("study.book.readError");
}

/**
 * 開いた定跡ファイルを持ち、いまの局面の定跡手を引く。定跡はノートに保存せず、画面を離れると閉じる。
 * 定跡の値は指した側から見た値なので、後手番の局面では符号を返して先手から見た値にする。
 * 局面に照らして指せない手は並べない。
 */
export function useStudyBook(
    node: KifuNode,
    /** いまの局面からノートにある手（USI）。 */
    noteMoves: ReadonlySet<string>,
): {
    state: StudyBookPanelState;
    openFile: (file: File) => void;
    close: () => void;
} {
    const [opened, setOpened] = useState<Opened>({ kind: "closed" });
    // 引いた結果は、どの定跡のどの局面の結果かと組にして持つ（局面を移った後や開き直した後に届いた古い結果を出さない）。
    const [found, setFound] = useState<{
        book: YaneuraOuBook;
        nodeId: string;
        moves: readonly StudyBookPanelMove[] | null;
        failed: boolean;
    } | null>(null);
    // 開く操作が重なったら、最後に選んだファイルだけを採る。
    const openSeq = useRef(0);

    const openFile = (file: File): void => {
        const seq = ++openSeq.current;
        setOpened({ kind: "loading", fileName: file.name });
        setFound(null);
        openYaneuraOuBook(file).then(
            (book) => {
                if (seq === openSeq.current) setOpened({ kind: "open", fileName: file.name, book });
            },
            (failure: unknown) => {
                if (seq === openSeq.current)
                    setOpened({
                        kind: "error",
                        fileName: file.name,
                        message: openErrorText(failure),
                    });
            },
        );
    };
    const close = (): void => {
        openSeq.current++;
        setOpened({ kind: "closed" });
        setFound(null);
    };

    const book = opened.kind === "open" ? opened.book : null;
    const position = node.positionAfter;
    const nodeId = node.id;
    useEffect(() => {
        if (!book) return;
        let cancelled = false;
        book.lookup(positionToBookKey(position)).then(
            (rows) => {
                if (cancelled) return;
                const moves =
                    rows === null
                        ? null
                        : rows
                              .filter((row) => applyUsiMoveStrict(position, row.usi).ok)
                              .map((row) => ({
                                  usi: row.usi,
                                  value:
                                      row.value === null
                                          ? null
                                          : position.turn === "gote"
                                            ? // 0 の符号を返して -0 にしない。
                                              0 - row.value
                                            : row.value,
                                  count: row.count,
                                  inNote: false,
                              }));
                setFound({ book, nodeId, moves, failed: false });
            },
            () => {
                if (!cancelled) setFound({ book, nodeId, moves: null, failed: true });
            },
        );
        return () => {
            cancelled = true;
        };
    }, [book, position, nodeId]);

    if (opened.kind === "closed") return { state: opened, openFile, close };
    if (opened.kind !== "open") return { state: opened, openFile, close };
    if (!found || found.book !== opened.book || found.nodeId !== nodeId)
        return { state: { kind: "loading", fileName: opened.fileName }, openFile, close };
    if (found.failed)
        return {
            state: { kind: "error", fileName: opened.fileName, message: t("study.book.readError") },
            openFile,
            close,
        };
    return {
        state: {
            kind: "ready",
            fileName: opened.fileName,
            moves:
                found.moves?.map((move) => ({ ...move, inNote: noteMoves.has(move.usi) })) ?? null,
        },
        openFile,
        close,
    };
}
