import { t, tRich } from "@shogi/i18n";
import { EngineControlPanel, ShogiMatch, useDevMode } from "@shogi/ui";
import { studyErrorText } from "@shogi/ui/study/errors";
import { Link, useBlocker, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { alertDialog, confirmDialog, dismissDialog } from "./components/AppDialogs";
import { HeaderNav } from "./components/HeaderNav";
import { PageHeader } from "./components/PageHeader";
import { useAccountNnue } from "./hooks/useAccountNnue";
import { usePlaySaves } from "./hooks/usePlaySaves";
import { clearEditedStart, createEditedStartKeeper, readPlayOpening } from "./lib/editedStart";
import { clearPlayHandoff, savePlayHandoff } from "./lib/playHandoff";
import { createWebEngineOptions, createWebWasmEngineClient } from "./platform/wasm-engine-client";

const panelEngine = createWebWasmEngineClient();

const LEAVE_MATCH_DIALOG_KEY = "leave-match";

// NNUE プリセット manifest.json の URL（環境変数で設定、必須）
const nnueManifestUrl = import.meta.env.VITE_NNUE_MANIFEST_URL as string;

function App() {
    const [engineOptions] = useState(createWebEngineOptions);
    const isDevMode = useDevMode();
    const navigate = useNavigate();
    const router = useRouter();
    const nnueAccount = useAccountNnue();
    const [panelPosition, setPanelPosition] = useState<{
        label?: string;
        sfen: string;
        moves?: string[];
    }>({ label: t("app.play.currentPositionLabel"), sfen: "startpos", moves: [] });
    // 棋譜ビューアの「この局面から対局」などから引き継がれた局面。あれば、その局面を読み込んだ
    // 検討の状態で開く（対局は始めない。先後・相手・持ち時間を選んでから「対局開始」を押す）。
    // 引き継ぎが無ければ、この画面で編集していた開始局面に戻す。読むのは最初の描画の 1 回だけ。
    const [opening] = useState(readPlayOpening);
    const [keepEditedStart] = useState(() => createEditedStartKeeper(opening.restored));
    // 対局中（一時停止を含む）にページを離れる前に確かめる（ヘッダーのリンクの押し間違いで対局を
    // 止めないようにする）。端末に残せていれば、再読み込みでは確かめない（続きから指せる）。
    const [isInMatch, setIsInMatch] = useState(false);
    const { saves, onPhaseChange, finishedGame } = usePlaySaves();
    useBlocker({
        shouldBlockFn: async () =>
            isInMatch &&
            !(await confirmDialog({
                title: t("app.play.leaveTitle"),
                description: t(
                    saves.saved ? "app.play.leaveSavedDescription" : "app.play.leaveDescription",
                ),
                actionLabel: t("app.play.leaveButton"),
                cancelLabel: t("app.play.returnButton"),
                primary: "cancel",
                key: LEAVE_MATCH_DIALOG_KEY,
            })),
        enableBeforeUnload: () => isInMatch && !saves.saved,
    });
    useEffect(() => {
        if (isInMatch) return () => dismissDialog(LEAVE_MATCH_DIALOG_KEY);
    }, [isInMatch]);

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.play.label") },
                ]}
                right={<HeaderNav />}
            />
            {/* 対局レイアウトは 3 カラム (サイドバー+盤+棋譜 ≈ 1260px) で幅が広い。
                中央寄せ・横スクロールの管理は PCLayout 側 (overflow-x-auto + mx-auto
                w-max) が担うため、ここでは max-width を課さず全幅で渡す。max-width で
                挟むと中央寄せが効かず常時横スクロールになる。 */}
            <main className="flex w-full flex-col gap-3 pt-3">
                <ShogiMatch
                    key={opening.review ? "review" : "normal"}
                    engineOptions={engineOptions}
                    isDevMode={isDevMode}
                    manifestUrl={nnueManifestUrl}
                    nnueAccount={nnueAccount}
                    allowAnalysisDuringMatch={true}
                    defaultNnuePresetKey={import.meta.env.VITE_DEFAULT_NNUE_PRESET}
                    aiIconUrl={`${import.meta.env.BASE_URL}ramu.jpeg`}
                    dogSoundBaseUrl={`${import.meta.env.BASE_URL}sounds/dog/v1/`}
                    onPositionSnapshot={(snapshot) => setPanelPosition(snapshot)}
                    initialReview={opening.review}
                    openEditorOnReady={opening.editing}
                    onPlayStartEdited={keepEditedStart}
                    reportStartAfterChoice={!opening.restored}
                    // 対局専用の画面。棋譜を調べる・検討するのは研究ノートで行う。
                    screen="play"
                    onPlayPhaseChange={(phase) => {
                        setIsInMatch(phase === "playing" || phase === "paused");
                        onPhaseChange(phase);
                        if (phase === "playing") clearEditedStart();
                    }}
                    onPlayReady={clearPlayHandoff}
                    playSaves={saves}
                    // はじめての人は「自分（先手）対 AI」から始める（保存済みの設定があればそれを使う）。
                    defaultSides={{
                        sente: { role: "human" },
                        gote: { role: "engine", engineId: engineOptions[0]?.id },
                    }}
                    playSetupFooter={
                        <p className="leading-relaxed text-wafuu-sumi-light">
                            {tRich("app.play.studySuggestion", {
                                intro: (chunks) => (
                                    <span key="intro" className="inline-block">
                                        {chunks}
                                    </span>
                                ),
                                destination: (chunks) => (
                                    <span key="destination" className="inline-block">
                                        {chunks}
                                    </span>
                                ),
                                studyLink: (chunks) => (
                                    <Link
                                        key="studyLink"
                                        to="/studies"
                                        className="font-medium text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                                    >
                                        {chunks}
                                    </Link>
                                ),
                            })}
                        </p>
                    }
                    // 読み込んだ棋譜（分岐・コメントごと）を研究ノートにして、その画面へ移る。
                    // 研究ノートの保存層は使うときだけ読み込む（対局だけの人には要らない）。
                    onOpenAsStudy={(tree, info) => {
                        void import("./lib/studyEntry")
                            .then(async (entry) => {
                                const game = finishedGame();
                                const { studyId } = game
                                    ? await entry.openStudyFromLocalGame(game)
                                    : await entry.createStudyFromKifuTree(tree, info);
                                if (!game) await entry.openStudyAtLastMove(studyId);
                                // 戻ってきたときに、設定でなく結果の画面を開けるようにする。
                                if (game) {
                                    await navigate({
                                        to: "/play",
                                        replace: true,
                                        state: { finishedGameId: game.record.id },
                                    });
                                }
                                await navigate({ to: "/studies/$studyId", params: { studyId } });
                                // 引き継ぎは別の画面へ移るときに消えるので、移り終えてから置く。研究ノートを
                                // 読み込む間に戻ると、この画面は開いたままなので、使わない引き継ぎを残さない。
                                if (info.unsavedStart && router.latestLocation.pathname !== "/play")
                                    savePlayHandoff(info.unsavedStart);
                            })
                            .catch((error: unknown) => {
                                console.error("[study] 研究ノートを作れませんでした", error);
                                void alertDialog({
                                    title: t("app.play.createStudyError"),
                                    description: studyErrorText(error),
                                });
                            });
                    }}
                />
                {isDevMode && <EngineControlPanel engine={panelEngine} position={panelPosition} />}
            </main>
        </>
    );
}

export default App;
