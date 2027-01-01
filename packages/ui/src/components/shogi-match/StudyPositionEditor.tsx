import type { KifuTree } from "@shogi/app-core";
import type { ComponentProps, ReactElement } from "react";
import { useRef, useState } from "react";
import { ShogiMatch } from "../shogi-match";

interface StudyPositionEditorProps
    extends Pick<
        ComponentProps<typeof ShogiMatch>,
        | "engineOptions"
        | "manifestUrl"
        | "defaultNnuePresetKey"
        | "fetchLegalMoves"
        | "onRequestNnueFilePath"
    > {
    /** 前に並べた局面。無ければ平手から並べる。読むのは最初の描画の 1 回だけ */
    initialSfen?: string;
    /** 並べている局面が変わった。平手のままなら null */
    onPositionChange?: (sfen: string | null) => void;
    /** 並べた局面のノートを作って開く。作れなかった理由は、受け取った側が出してから終える */
    onCreate: (tree: KifuTree) => Promise<void>;
    /** やめる。`discards` が偽なら、前に並べた局面をまだ盤に出していないことがある */
    onCancel: (discards: boolean) => void;
}

/**
 * 研究ノートの開始局面を並べる画面。対局画面のファイルに入るので、study-workspace/ に置くと、
 * 対局画面を開くだけで研究ノートの画面一式 (~350KB) まで読み込む。
 */
export function StudyPositionEditor({
    initialSfen,
    onPositionChange,
    onCreate,
    onCancel,
    ...matchProps
}: StudyPositionEditorProps): ReactElement {
    const [initialReview] = useState(() =>
        initialSfen === undefined ? undefined : { sfen: initialSfen, moves: [] },
    );
    const [creating, setCreating] = useState(false);
    // 続けて押した 2 回目は、作成中の表示に変わる前に届くことがある。
    const creatingRef = useRef(false);
    const create = async (tree: KifuTree) => {
        if (creatingRef.current) return;
        creatingRef.current = true;
        setCreating(true);
        await onCreate(tree);
        creatingRef.current = false;
        setCreating(false);
    };
    return (
        <ShogiMatch
            {...matchProps}
            screen="play"
            studyPosition={{ creating, onCancel }}
            openEditorOnReady="requested"
            initialReview={initialReview}
            onPlayStartEdited={(start) => onPositionChange?.(start?.sfen ?? null)}
            onOpenAsStudy={(tree) => void create(tree)}
        />
    );
}
