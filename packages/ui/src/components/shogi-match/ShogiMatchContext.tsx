import type { GameResult, Player } from "@shogi/app-core";
import type { EngineInfoEvent } from "@shogi/engine-client";
import type { ReactNode } from "react";
import { createContext, useContext } from "react";
import type { SoundVoice } from "../../hooks/useShogiSound";
import type { PlayRecord } from "../../record/playRecord";
import type { PieceBoxConfig } from "./hooks/usePieceBox";
import type { PlayHintSearchStatus } from "./hooks/usePlayHintSearch";

/**
 * 対局画面（`screen="play"`）の進み具合。
 * - setup: 対局の設定（相手・手番・時間を選んで始める）
 * - editing: 開始局面の編集（駒落ち・指定局面から指すとき）
 * - playing / paused: 対局中・一時停止中
 * - finished: 終局後（結果を出し、研究ノートでの振り返りへ誘導する）
 */
export type PlayPhase = "setup" | "editing" | "playing" | "paused" | "finished";

/** 研究ノートの開始局面を並べるために開いた編集。対局の設定へは行かない。 */
export interface StudyPositionEditing {
    /** 並べた局面のノートを作って開いている最中か。この間の編集はノートに入らないので、受け付けない */
    creating: boolean;
    /** 並べるのをやめて、開いた元の画面へ戻る。`discards` は、利用者が並べた駒を捨てると決めたか */
    onCancel: (discards: boolean) => void;
}

/** 対局画面（`screen="play"`）のレイアウトが使う状態と操作。 */
export interface PlayScreenConfig {
    phase: PlayPhase;
    /** 研究ノートの局面を並べる編集なら入る。対局の開始局面の編集では null */
    studyPosition: StudyPositionEditing | null;
    /**
     * 「もう一局」を押してから、次の対局が動き出すまでの間か。この間の `phase` は "playing" で、盤を
     * 残したまま初形に戻す（設定の画面を挟まない）。
     */
    preparingRematch: boolean;
    /** 対局の AI がいま考えている探索の途中経過（考えていなければ null） */
    liveSearch: { side: Player; event: EngineInfoEvent } | null;
    /** 平手の開始局面以外（編集した局面・引き継いだ局面）から始めるか */
    isCustomStart: boolean;
    /** 前の対局を片付けている最中か（その間は、対局を始める操作を受け付けない） */
    busy: boolean;
    /** busy の理由（対局の準備・盤の並べ直し・局面の読み込み）。開始ボタンに理由を出すのに使う */
    busyReason: "starting" | "resetting" | "loading" | null;
    /** 対局を始める（設定・編集から）／再開する（一時停止から）。`notice` は始めに 1 度だけ出す知らせ */
    startMatch: (notice?: string) => Promise<void>;
    /** 始める準備（`busyReason` が "starting" の間）をやめて、同じ局面の設定に戻る */
    cancelStart: () => void;
    /** この対局が何手目の局面から始まったか（平手・編集した局面は 0。引き継いだ棋譜はその手数） */
    startPly: number;
    /** 対局の始めに出す知らせ（振り駒の結果など）。無ければ null */
    startNotice: string | null;
    /** 開始局面の編集を開く・閉じる */
    openPositionEditor: () => void;
    closePositionEditor: () => void;
    /** 編集を始める前の局面に戻して、編集を閉じる */
    cancelPositionEditor: () => void;
    /** 開始局面の編集で、始めたときから局面が変わっているか */
    hasEdits: boolean;
    /** 平手の開始局面に戻す */
    resetToStartpos: () => void;
    /** 開始局面の編集で使う駒箱 */
    pieceBox: PieceBoxConfig;
    /** 開始局面の編集を 1 つ元に戻す。戻す編集が無ければ null */
    undoEdit: (() => void) | null;
    /** いまの開始局面（SFEN。平手は "startpos" のこともある） */
    startSfen: string;
    /** 開始局面を、指定の局面（駒落ちなど）に替える */
    loadStartPosition: (sfen: string) => void;
    /** 対局者の名前（人は「あなた」、AI はその名前） */
    playerNames: Record<Player, string>;
    recordPlayerNames?: Record<Player, string>;
    /** 開始局面の編集中の手番（どちらから指し始めるか）と、その切り替え */
    editTurn: Player;
    setEditTurn: (turn: Player) => void;
    /** 手番側に王手がかかっているか（対局中だけ見る） */
    inCheck: boolean;
    /** 終局後・一時停止から、同じ開始局面で設定に戻る */
    newGame: () => void;
    /** 「対局をやめる」の確認を開いている間は、評価関数のダウンロードの確認を出さずに待たせる */
    quitConfirmOpen: boolean;
    setQuitConfirmOpen: (open: boolean) => void;
    /** この対局が端末に残っているか（やめても・離れても、あとから続きを指せるか） */
    saved: boolean;
    /** 続きから指せる、指しかけの対局。無ければ null */
    resumable: PlayRecord | null;
    /** 指しかけの対局を読み込んで、続きから始める */
    resumeSaved: () => void;
    /** 終局後に、同じ設定・同じ開始局面ですぐもう一局始める */
    rematch: () => void;
    /** 「もう一局」の準備をやめて、設定に戻る */
    cancelRematch: () => void;
    /** いまの棋譜（指し手が無ければ局面）を研究ノートにする。できないときは null */
    openStudy: (() => void) | null;
    /** いまの局面のヒント（候補手）を求める。上限の時間まで読み、候補と読み筋を更新し続ける */
    requestHint: () => void;
    /** 止めた・上限まで読んだヒントを、その続きから読む（再開できるエンジンだけ） */
    resumeHint: () => void;
    /** ヒントの読みの状態（読んでいるか・続きを読めるか・時間・局面数） */
    hintStatus: PlayHintSearchStatus;
    /** 読みかけのヒントを止める（それまでの候補は残す） */
    stopHint: () => void;
    /** ヒントで並べる候補の数（MultiPV） */
    hintMultiPv: number;
    setHintMultiPv: (count: number) => void;
    /** この対局でヒントを求めた回数 */
    hintCount: number;
    /** 最後にヒントを求めた手数（その局面を見ている間だけ結果を出す）。求めていなければ null */
    hintPly: number | null;
    /** 設定の欄の下に出す、ほかのページへの案内（研究ノートなど）。無ければ null */
    setupFooter: ReactNode;
    /** 終局の結果（終局後だけ） */
    gameResult: GameResult | null;
    /** 終局のダイアログを出しているか（終局で開き、閉じたあとは結果の欄だけを出す） */
    resultDialogOpen: boolean;
    /** 閉じたあとに利用者が開き直したダイアログか（終局の知らせの判子は出さない） */
    resultReopened: boolean;
    openResultDialog: () => void;
    closeResultDialog: () => void;
}

interface ShogiMatchConfig {
    /** AIアイコンのURL */
    aiIconUrl: string;
    /** プリセットごとの AI アイコン */
    presetIconUrls: Record<string, string>;
    /** 各側で選択されている内蔵 AI のプリセット */
    aiPresetKeys: Partial<Record<Player, string | null>>;
    /** 棋譜読込の欄の下に足す操作（読み込んだ棋譜を研究ノートにする、など）。無ければ null */
    kifuImportExtra: ReactNode;
    /**
     * 棋譜を見るだけの画面（棋譜ビューア・観戦）か。true のとき、対局開始・対局再開・棋譜読込・
     * 局面編集・平手に戻すを出さない。
     */
    viewerMode: boolean;
    /** 観戦の棋譜を表示する設定。 */
    spectateMode?: boolean;
    reviewReady: boolean;
    /** 棋譜を見るだけの画面で、最初の棋譜を盤へ取り込んでいる間 true（手が増えた後の取り込みでは false）。 */
    reviewLoading: boolean;
    /** 棋譜を見るだけの画面で、指し手が無いときに棋譜の欄へ出す内容。無ければ null（既定の文を出す） */
    reviewEmptyNote: ReactNode;
    /**
     * PC の盤のすぐ上（対局時計の位置）に出す内容。指定すると対局時計の代わりに出る
     * （棋譜ビューアの対局者名など）。無ければ null
     */
    boardTopContent: ReactNode;
    /**
     * スマホの盤の上の 1 行（手数・反転・サウンドの行）の左側に出す内容
     * （棋譜ビューアの対局者名など）。無ければ null
     */
    mobileHeaderContent: ReactNode;
    /**
     * スマホの検討の画面で、評価値の行（「グラフ・読み筋」の隣）に足す操作
     * （棋譜ビューアの「研究ノートで開く」など）。無ければ null
     */
    mobileReviewActions: ReactNode;
    /**
     * 評価値グラフを常に出すか（折りたたみの操作を出さない）。棋譜ビューアのように、
     * グラフを隠す理由の無い画面で true にする。
     */
    evalGraphPinned: boolean;
    /** 対局画面（`screen="play"`）のときだけ入る。それ以外の画面では null */
    play: PlayScreenConfig | null;
    /** 着手音の鳴らし方（犬・通常）を選べるか。CPU 戦で犬の音源があるときだけ true */
    soundVoiceSelectable: boolean;
    /** 選んだ着手音を試しに鳴らす。無ければ null */
    previewSound: ((voice: SoundVoice) => void) | null;
}

const defaultConfig: ShogiMatchConfig = {
    aiIconUrl: "/ramu.jpeg",
    presetIconUrls: {},
    aiPresetKeys: {},
    kifuImportExtra: null,
    viewerMode: false,
    reviewReady: false,
    reviewLoading: false,
    reviewEmptyNote: null,
    boardTopContent: null,
    mobileHeaderContent: null,
    mobileReviewActions: null,
    evalGraphPinned: false,
    play: null,
    soundVoiceSelectable: false,
    previewSound: null,
};

const ShogiMatchContext = createContext<ShogiMatchConfig>(defaultConfig);

export function useShogiMatchConfig(): ShogiMatchConfig {
    return useContext(ShogiMatchContext);
}

interface ShogiMatchProviderProps {
    config: Partial<ShogiMatchConfig>;
    children: ReactNode;
}

export function ShogiMatchProvider({ config, children }: ShogiMatchProviderProps) {
    const mergedConfig = {
        aiIconUrl: config.aiIconUrl ?? defaultConfig.aiIconUrl,
        presetIconUrls: config.presetIconUrls ?? defaultConfig.presetIconUrls,
        aiPresetKeys: config.aiPresetKeys ?? defaultConfig.aiPresetKeys,
        kifuImportExtra: config.kifuImportExtra ?? defaultConfig.kifuImportExtra,
        viewerMode: config.viewerMode ?? defaultConfig.viewerMode,
        spectateMode: config.spectateMode,
        reviewReady: config.reviewReady ?? defaultConfig.reviewReady,
        reviewLoading: config.reviewLoading ?? defaultConfig.reviewLoading,
        reviewEmptyNote: config.reviewEmptyNote ?? defaultConfig.reviewEmptyNote,
        boardTopContent: config.boardTopContent ?? defaultConfig.boardTopContent,
        mobileHeaderContent: config.mobileHeaderContent ?? defaultConfig.mobileHeaderContent,
        mobileReviewActions: config.mobileReviewActions ?? defaultConfig.mobileReviewActions,
        evalGraphPinned: config.evalGraphPinned ?? defaultConfig.evalGraphPinned,
        play: config.play ?? defaultConfig.play,
        soundVoiceSelectable: config.soundVoiceSelectable ?? defaultConfig.soundVoiceSelectable,
        previewSound: config.previewSound ?? defaultConfig.previewSound,
    };
    return <ShogiMatchContext.Provider value={mergedConfig}>{children}</ShogiMatchContext.Provider>;
}
