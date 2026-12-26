import { t, tRich } from "@shogi/i18n";
import { EngineControlPanel, ShogiMatch, useDevMode } from "@shogi/ui";
import { studyErrorText } from "@shogi/ui/study/errors";
import { Link, useBlocker, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { alertDialog, confirmDialog, dismissDialog } from "./components/AppDialogs";
import { HeaderNav } from "./components/HeaderNav";
import { PageHeader } from "./components/PageHeader";
import { useAccountNnue } from "./hooks/useAccountNnue";
import { useOpenInBook } from "./hooks/useOpenInBook";
import { type FinishedGame, usePlaySaves } from "./hooks/usePlaySaves";
import { clearPlayHandoff, readPlayHandoff } from "./lib/playHandoff";
import { createWebEngineOptions, createWebWasmEngineClient } from "./platform/wasm-engine-client";

declare module "@tanstack/react-router" {
    interface HistoryState {
        /** 結果の画面から定跡へ移った対局。端末に残せていなくても、戻ったときに出し直せるように記録ごと持つ。 */
        finishedGame?: FinishedGame;
    }
}

const panelEngine = createWebWasmEngineClient();

const LEAVE_MATCH_DIALOG_KEY = "leave-match";

// NNUE プリセット manifest.json の URL（環境変数で設定、必須）
const nnueManifestUrl = import.meta.env.VITE_NNUE_MANIFEST_URL as string;

function App() {
    const [engineOptions] = useState(createWebEngineOptions);
    const openInBook = useOpenInBook("play");
    const isDevMode = useDevMode();
    const navigate = useNavigate();
    const { history } = useRouter();
    const nnueAccount = useAccountNnue();
    const [panelPosition, setPanelPosition] = useState<{
        label?: string;
        sfen: string;
        moves?: string[];
    }>({ label: t("app.play.currentPositionLabel"), sfen: "startpos", moves: [] });
    // 棋譜ビューアの「この局面から対局」などから引き継がれた局面。あれば、その局面を読み込んだ
    // 検討の状態で開く（対局は始めない。先後・相手・持ち時間を選んでから「対局開始」を押す）。
    // 読むのは最初の描画の 1 回だけで、消すのは描画が確定してから（描画のやり直しや
    // StrictMode の二重実行で、読む前に消えてしまわないようにする）。
    const [initialReview] = useState(readPlayHandoff);
    useEffect(() => {
        clearPlayHandoff();
    }, []);
    // 対局中（一時停止を含む）にページを離れる前に確かめる（ヘッダーのリンクの押し間違いで対局を
    // 止めないようにする）。端末に残せていれば、再読み込みでは確かめない（続きから指せる）。
    const [isInMatch, setIsInMatch] = useState(false);
    const [returned] = useState(() => history.location.state.finishedGame);
    const { saves, onLeaveMatch, finishedRecord, savedFinishedGame } = usePlaySaves(returned);
    const showsResult = useRef(false);
    const rememberFinished = (finishedGame?: FinishedGame) => {
        void navigate({
            to: "/play",
            state: { finishedGame },
            replace: true,
            ignoreBlocker: true,
        });
    };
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
                    key={initialReview ? "review" : "normal"}
                    engineOptions={engineOptions}
                    isDevMode={isDevMode}
                    manifestUrl={nnueManifestUrl}
                    nnueAccount={nnueAccount}
                    allowAnalysisDuringMatch={true}
                    defaultNnuePresetKey={import.meta.env.VITE_DEFAULT_NNUE_PRESET}
                    aiIconUrl={`${import.meta.env.BASE_URL}ramu.jpeg`}
                    dogSoundBaseUrl={`${import.meta.env.BASE_URL}sounds/dog/v1/`}
                    onPositionSnapshot={(snapshot) => setPanelPosition(snapshot)}
                    initialReview={initialReview}
                    // 対局専用の画面。棋譜を調べる・検討するのは研究ノートで行う。
                    screen="play"
                    onPlayPhaseChange={(phase) => {
                        setIsInMatch(phase === "playing" || phase === "paused");
                        if (phase === "setup") onLeaveMatch();
                        // 次の対局へ進んだ後に読み込み直しても、前の結果へ戻さない。
                        const left = showsResult.current && phase !== "finished";
                        showsResult.current = phase === "finished";
                        if (left && history.location.state.finishedGame) rememberFinished();
                    }}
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
                    onOpenInBook={(handoff) =>
                        openInBook(handoff, () => {
                            const record = finishedRecord();
                            if (record) rememberFinished({ record, ply: handoff.ply });
                        })
                    }
                    // 端末に残した対局は、前に作ったノートがあればそれを開く。残していなければ、
                    // 盤の手順からノートを作る。
                    // 研究ノートの保存層は使うときだけ読み込む（対局だけの人には要らない）。
                    onOpenAsStudy={(tree, info) => {
                        const savedGame = savedFinishedGame();
                        void import("./lib/studyEntry")
                            .then(async (entry) => {
                                if (savedGame) return entry.openStudyFromLocalGame(savedGame);
                                const created = await entry.createStudyFromKifuTree(tree, info);
                                // 指した対局の振り返りは、終局の局面から見始める。
                                await entry.openStudyAtLastMove(created.studyId);
                                return created;
                            })
                            .then(({ studyId }) =>
                                navigate({ to: "/studies/$studyId", params: { studyId } }),
                            )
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
