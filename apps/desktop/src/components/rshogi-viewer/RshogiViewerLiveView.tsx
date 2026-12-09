import { getLegalMoves } from "@shogi/engine-tauri";
import { t } from "@shogi/i18n";
import type { EngineOption, PlayFromPosition } from "@shogi/ui";
import { RshogiCsaLiveViewer } from "@shogi/ui";
import { Button } from "@shogi/ui/components/button";
import type { ReactElement } from "react";

const nnueManifestUrl = import.meta.env.VITE_NNUE_MANIFEST_URL as string;

interface Props {
    engineOption: EngineOption;
    gameId: string;
    onBackToList: () => void;
    onBackToLocal: () => void;
    /** 「この局面から対局」。いま表示している局面を受け取り、ローカル対局へ引き継ぐ。 */
    onPlayFromPosition: (position: PlayFromPosition) => void;
}

/**
 * Desktop 用の rshogi 進行中対局 (live spectate) ビュー。
 *
 * Web 側 `RshogiViewerLivePage` と同一の `RshogiCsaLiveViewer` を表示する。
 * gameId は呼出側 (`App.tsx`) で保持し、戻るボタンで一覧 / ローカル対局へ遷移する。
 */
export function RshogiViewerLiveView({
    engineOption,
    gameId,
    onBackToList,
    onBackToLocal,
    onPlayFromPosition,
}: Props): ReactElement {
    const apiBaseUrl =
        (import.meta.env.VITE_RSHOGI_API_BASE as string | undefined)?.trim() || undefined;

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={onBackToLocal}>
                    {t("desktop.viewer.backToLocalButton")}
                </Button>
                <Button variant="outline" size="sm" onClick={onBackToList}>
                    {t("desktop.viewer.backToListButton")}
                </Button>
                <span className="text-sm font-semibold text-wafuu-sumi">rshogi viewer (live)</span>
                <span className="text-xs text-wafuu-sumi-light">
                    {t("desktop.viewer.gameIdLabel", { gameId })}
                </span>
            </div>
            <RshogiCsaLiveViewer
                gameId={gameId}
                engineOptions={[engineOption]}
                manifestUrl={nnueManifestUrl}
                apiBaseUrl={apiBaseUrl}
                onPlayFromPosition={onPlayFromPosition}
                fetchLegalMoves={(sfen, moves, options) =>
                    getLegalMoves({ sfen, moves, passRights: options?.passRights })
                }
                isDevMode={import.meta.env.DEV}
            />
        </div>
    );
}
