import { getLegalMoves } from "@shogi/engine-tauri";
import { t } from "@shogi/i18n";
import type { EngineOption, PlayFromPosition } from "@shogi/ui";
import { RshogiCsaViewer } from "@shogi/ui";
import { MobileReviewActionButton } from "@shogi/ui/presentation/mobile-review-action";
import { StudyNoteIcon } from "@shogi/ui/presentation/shell-icons";
import { Button } from "@shogi/ui/primitives/button";
import type { ComponentProps, ReactElement } from "react";

/** 棋譜ビューアが渡す棋譜（「研究ノートで開く」の材料）。 */
type ViewerGame = Parameters<
    NonNullable<ComponentProps<typeof RshogiCsaViewer>["renderGameAction"]>
>[0];

const nnueManifestUrl = import.meta.env.VITE_NNUE_MANIFEST_URL as string;

interface Props {
    engineOption: EngineOption;
    gameId: string;
    onBackToList: () => void;
    onBackToLocal: () => void;
    /** 「この局面から対局」。いま表示している局面を受け取り、ローカル対局へ引き継ぐ。 */
    onPlayFromPosition: (position: PlayFromPosition) => void;
    /** 「研究ノートで開く」。同じ棋譜のノートがあればそれを開き、無ければ作る。 */
    onOpenAsStudy: (game: ViewerGame, position: PlayFromPosition) => void;
}

export function RshogiViewerView({
    engineOption,
    gameId,
    onBackToList,
    onBackToLocal,
    onPlayFromPosition,
    onOpenAsStudy,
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
                <span className="text-sm font-semibold text-wafuu-sumi">rshogi viewer</span>
                <span className="text-xs text-wafuu-sumi-light">
                    {t("desktop.viewer.gameIdLabel", { gameId })}
                </span>
            </div>
            <RshogiCsaViewer
                gameId={gameId}
                engineOptions={[engineOption]}
                manifestUrl={nnueManifestUrl}
                apiBaseUrl={apiBaseUrl}
                // この画面から先へ進む操作は 2 つ。主が「研究ノートで開く」、従が「この局面から対局」。
                renderGameAction={(game, { compact, getPosition }) =>
                    // 狭い窓 (スマホの配置) では、盤の下の操作の行にグラフ・対局情報と同じ形で置く。
                    compact ? (
                        <MobileReviewActionButton
                            tone="primary"
                            onClick={() => onOpenAsStudy(game, getPosition())}
                            aria-label={t("desktop.viewer.openStudyButton")}
                            icon={<StudyNoteIcon className="h-5 w-5" />}
                            label={t("app.openStudy.compactLabel")}
                        />
                    ) : (
                        <Button type="button" onClick={() => onOpenAsStudy(game, getPosition())}>
                            {t("desktop.viewer.openStudyButton")}
                        </Button>
                    )
                }
                onPlayFromPosition={onPlayFromPosition}
                fetchLegalMoves={(sfen, moves, options) =>
                    getLegalMoves({ sfen, moves, passRights: options?.passRights })
                }
                isDevMode={true}
            />
        </div>
    );
}
