import type { KifuTree } from "@shogi/app-core";
import { getLegalMoves } from "@shogi/engine-tauri";
import { t } from "@shogi/i18n";
import type { StudySync } from "@shogi/study-client";
import { type EngineOption, StudyPositionEditor } from "@shogi/ui";
import { OverlayError } from "@shogi/ui/components/overlay-notice";
import { createStudyFromKifuTree } from "@shogi/ui/study/entry";
import { studyErrorText } from "@shogi/ui/study/errors";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { requestNnueFilePath } from "../../platform/nnueFilePicker";
import { getDesktopStudySync } from "../../studies/desktopStudySync";

interface Props {
    engineOptions: EngineOption[];
    onOpenStudy: (studyId: string) => void;
    onCancel: () => void;
    /** 同期エンジンの差し替え（テスト用）。省略時はアプリのもの。 */
    sync?: StudySync;
}

/** 研究ノートの「局面を並べて作る」（Desktop）。並べた局面から、新しいノートを作って開く。 */
export function StudyPositionView({
    engineOptions,
    onOpenStudy,
    onCancel,
    sync = getDesktopStudySync(),
}: Props): ReactElement {
    const [error, setError] = useState<string | null>(null);
    const isShownRef = useRef(true);
    useEffect(() => {
        isShownRef.current = true;
        return () => {
            isShownRef.current = false;
        };
    }, []);
    const create = async (tree: KifuTree) => {
        setError(null);
        try {
            const { studyId } = await createStudyFromKifuTree(tree, {}, { sync });
            // 保存を待つ間にやめていたら、戻った画面から動かさない。
            if (isShownRef.current) onOpenStudy(studyId);
        } catch (failure) {
            console.error("[study] 研究ノートを作れませんでした", failure);
            setError(t("desktop.app.createStudyError", { detail: studyErrorText(failure) }));
        }
    };
    return (
        <>
            <StudyPositionEditor
                engineOptions={engineOptions}
                manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                defaultNnuePresetKey={import.meta.env.VITE_DEFAULT_NNUE_PRESET}
                fetchLegalMoves={(sfen, moves, options) =>
                    getLegalMoves({ sfen, moves, passRights: options?.passRights })
                }
                onRequestNnueFilePath={requestNnueFilePath}
                onCreate={create}
                onCancel={onCancel}
            />
            <OverlayError message={error} onDismiss={() => setError(null)} />
        </>
    );
}
