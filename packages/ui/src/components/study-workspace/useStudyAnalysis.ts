/**
 * 研究ノートの解析の実行。
 *
 * 既存の検討モードと同じ部品（エンジンのプール、NNUE の解決、AI のダウンロード確認、
 * 解析の設定の保存先）を使い、結果を研究ノートの操作（`ensureLayer` / `putAnalysis`）にして流す。
 * 解析を始めた時点の設定から解析レイヤーを決め、その探索の結果に最後まで付けて運ぶ。
 */

import {
    buildStudyLayerRefFromNnue,
    buildStudyLayerSpec,
    createDefaultNnueSelection,
    createStudyAnalysisCollector,
    DEFAULT_PRESET_KEY,
    type KifuTree,
    type NnueMeta,
    type NnueSelection,
    type PresetConfig,
    type ResolvedNnue,
    STUDY_LIMITS,
    type StudyAnalysisCollector,
    type StudyAnalysisCompletion,
    type StudyAnalysisResult,
    type StudyDocument,
    type StudyLayer,
    type StudyLayerRef,
    type StudyLayerSpecInput,
    type StudyOp,
    studyLineFitsPassLimit,
    studyPassRightsForLine,
} from "@shogi/app-core";
import type { EngineInfoEvent } from "@shogi/engine-client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useNnueContextOptional } from "../../providers/NnueContext";
import { useUsageTracker } from "../../providers/UsageContext";
import { type AnalysisJob, useEnginePool } from "../shogi-match/hooks/useEnginePool";
import { useLocalStorage } from "../shogi-match/hooks/useLocalStorage";
import { useMatchNnueDownload } from "../shogi-match/hooks/useMatchNnueDownload";
import { useNnueManager } from "../shogi-match/hooks/useNnueManager";
import {
    type AnalysisSettings,
    DEFAULT_ANALYSIS_SETTINGS,
    type EngineOption,
    type Message,
    normalizeAnalysisSettings,
} from "../shogi-match/types";
import { sidesWithoutKing } from "../shogi-match/utils/boardUtils";
import { collectTreeAnalysisJobs } from "../shogi-match/utils/branchTreeUtils";
import { resolveStudyThreads, splitStudyBatchThreads } from "../shogi-match/utils/threadOptions";
import {
    createStudyLiveThrottle,
    createStudyReadingTracker,
    type StudyReadingStatus,
} from "./studyReadingProgress";
import { countStudyUnanalyzed, studyPathTo } from "./studyView";
import {
    PREVIEW_INTERVAL_MS,
    PROGRESS_INTERVAL_MS,
    progressKeyOf,
    useStudyDeepSearch,
} from "./useStudyDeepSearch";

/**
 * 「読む」（1 局面の読み）の結果を保存する設定の時間（ミリ秒）。読みは止めるまで続くが、保存する設定の見分けに
 * この値を使い、これより長く読んでから止めた結果を「済んだ」とする。
 */
export const STUDY_DEEP_TIME_MS = 30_000;
/** 「読む」の結果を保存する設定の深さ（設定の見分けに使う。読みは止めるまで続く）。 */
const STUDY_DEEP_DEPTH = 64;
/**
 * 続きから読めないエンジンで「読む」ときの探索時間。止めるか局面を移るまで 1 回の探索で読み続けるが、
 * 解析の部品は深さの上限と時間で探索を指定するので、時間をごく長くする。
 */
const STUDY_UNBOUNDED_READ_TIME_MS = 24 * 60 * 60 * 1000;
/** 「読む」（1 局面の読み）の結果を保存する設定か。 */
export function isStudyAutoReadLayer(layer: Pick<StudyLayer, "spec">): boolean {
    return (
        layer.spec.limits.timeMs === STUDY_DEEP_TIME_MS &&
        layer.spec.limits.depth === STUDY_DEEP_DEPTH
    );
}

/** 解析結果の評価関数が、評価関数の情報（`meta`）と同じ中身・同じ設定か。 */
function isSameStudyEvaluation(
    evaluation: StudyLayer["spec"]["evaluation"],
    meta: NnueMeta,
): boolean {
    if (meta.fvScale === undefined) return false;
    return (
        evaluation.nnueSha256 === meta.contentHashSha256.toLowerCase() &&
        evaluation.fvScale === meta.fvScale &&
        evaluation.progressSha256 === (meta.progressCoefficientsSha256?.toLowerCase() ?? null) &&
        (evaluation.layerStacks?.bucketMode ?? null) === (meta.layerStacks?.bucketMode ?? null) &&
        (evaluation.layerStacks?.progressBuckets ?? null) ===
            (meta.layerStacks?.progressBuckets ?? null)
    );
}

function isEmptyStudyEvaluation(evaluation: StudyLayer["spec"]["evaluation"]): boolean {
    return (
        evaluation.nnueSha256 === null &&
        evaluation.fvScale === null &&
        evaluation.progressSha256 === null &&
        evaluation.layerStacks === null
    );
}

/** プリセットの評価関数のうち、解析を始めるときに選ぶもの（同じプリセットのいちばん新しいもの）。 */
function latestStudyPreset(nnueList: readonly NnueMeta[], presetKey: string): NnueMeta | undefined {
    return nnueList
        .filter((item) => item.presetKey === presetKey)
        .sort((a, b) => b.createdAt - a.createdAt)[0];
}

/**
 * 結果の続きを解析するときに、保存時と同じ評価関数を用意できるか。続きの解析と同じ規則で評価関数を選ぶ
 * （プリセットで作った結果はプリセットの最新の版、それ以外は同じ中身の評価関数）。プリセットが未導入・
 * 別の版なら、同じ中身を手で登録していても続きにならない。続きの解析はノード数の上限を付けないので、
 * 付けた結果も続きにならない。
 */
export function isStudyLayerEvaluationAvailable(
    layer: Pick<StudyLayer, "spec" | "display">,
    nnueList: readonly NnueMeta[],
    isExternalEngine: boolean,
): boolean {
    if (layer.spec.limits.nodes !== null) return false;
    const evaluation = layer.spec.evaluation;
    // 外部エンジンと駒得の評価は、評価関数の情報を空にして結果を作るので、空の結果だけが続きになる。
    if (isExternalEngine || evaluation.nnueSha256 === null) {
        return isEmptyStudyEvaluation(evaluation);
    }
    const presetKey = layer.display.presetKey;
    if (presetKey) {
        const latest = latestStudyPreset(nnueList, presetKey);
        return latest !== undefined && isSameStudyEvaluation(evaluation, latest);
    }
    const sha256 = evaluation.nnueSha256;
    const stored = nnueList.find((nnue) => nnue.contentHashSha256.toLowerCase() === sha256);
    return stored !== undefined && isSameStudyEvaluation(evaluation, stored);
}

/**
 * 内蔵エンジンの解析結果が、選んでいる AI（評価関数）で作ったものか。解析を始めるときと同じ規則で
 * 評価関数を選び（プリセットは同じプリセットのいちばん新しいもの）、解析の設定の見分けに使う値を
 * すべて比べる（名前が同じ別の評価関数や、FV_SCALE を変えた後の結果を取り違えないように）。
 * 自分で足した評価関数の情報がまだ読めていなければ、一致とはみなさない。
 */
export function isStudyLayerOfSelectedAi(
    layer: Pick<StudyLayer, "spec" | "display">,
    selection: NnueSelection,
    nnueList: readonly NnueMeta[],
    /** 評価関数の一覧を読み込んでいる途中か（途中なら、プリセットが端末に無いとはまだ言えない）。 */
    isNnueListLoading = false,
): boolean {
    const evaluation = layer.spec.evaluation;
    const { presetKey, nnueId } = selection;
    if (!presetKey && !nnueId) return evaluation.nnueSha256 === null;
    const meta = presetKey
        ? latestStudyPreset(nnueList, presetKey)
        : nnueList.find((item) => item.id === nnueId);
    // プリセットをこの端末にまだ用意していなければ、どの版かは分からないので、プリセットで見分ける
    // （別の端末で解析したノートを開いたときに、同じ設定の結果を別のものとみなさないように）。
    if (meta === undefined && presetKey) {
        if (isNnueListLoading) return false;
        return layer.display.presetKey === presetKey;
    }
    return meta !== undefined && isSameStudyEvaluation(evaluation, meta);
}

/** 解析結果の AI の名前（評価関数の名前。外部エンジンはエンジンの名前）。 */
export function studyLayerAiName(layer: Pick<StudyLayer, "display">): string {
    const name =
        layer.display.nnueName?.trim() || layer.display.label.replace(/・[^・]*$/, "").trim();
    return name === "" ? "AI" : name;
}

/** 全体の解析の 1 手あたりの上限（例: `1 手 1 秒`）。解析の設定の「全体の解析の時間（1 手）」と同じ言い方。 */
function studyBudgetLabel(limits: StudyLayer["spec"]["limits"]): string {
    if (limits.timeMs !== null) return `1 手 ${formatSeconds(limits.timeMs)}`;
    if (limits.depth !== null) return `1 手 深さ ${limits.depth} まで`;
    if (limits.nodes !== null) return `1 手 ${limits.nodes.toLocaleString("ja-JP")} 局面まで`;
    return "全体の解析";
}

/**
 * 解析結果の名前（例: `RAMU・1 手 1 秒`。読み方の「読む」で読んだ結果は `RAMU・読む`）。保存された
 * 表示名（`display.label`）は、時間が何の時間か分からない形（`RAMU・1 秒`）で残っているので、条件から
 * 組み立て直す。同じ AI・同じ時間で候補手の数だけが違う結果が並ぶときは、候補手の数を添えて見分ける。
 */
export function studyLayerName(
    layer: Pick<StudyLayer, "spec" | "display">,
    layers: ReadonlyArray<Pick<StudyLayer, "spec" | "display">> = [],
): string {
    const aiName = studyLayerAiName(layer);
    if (isStudyAutoReadLayer(layer)) return `${aiName}・読む`;
    const name = `${aiName}・${studyBudgetLabel(layer.spec.limits)}`;
    const { timeMs, depth, nodes } = layer.spec.limits;
    const clashes = layers.some(
        (other) =>
            other.spec.multiPv !== layer.spec.multiPv &&
            !isStudyAutoReadLayer(other) &&
            studyLayerAiName(other) === aiName &&
            other.spec.limits.timeMs === timeMs &&
            other.spec.limits.depth === depth &&
            other.spec.limits.nodes === nodes,
    );
    return clashes ? `${name}・候補 ${layer.spec.multiPv}` : name;
}

/** NNUE を使わない（駒得だけで評価する）ときの AI の表示名。 */
const MATERIAL_AI_NAME = "簡易AI（駒得）";
/** NNUE を使わない AI の選択。ダウンロードなしで解析を始められる。 */
const MATERIAL_SELECTION: NnueSelection = { presetKey: null, nnueId: null };

/** 解析結果を文書へ反映する間隔（ミリ秒）。1 局面ごとに反映すると、局面の多いノートで画面が重くなる。 */
const RESULT_FLUSH_INTERVAL_MS = 400;

/**
 * 操作を渡した結果。保存できなかった（上限を超えた、など）とき `false` で解決する Promise を
 * 返すと、解析を止める。何も返さなければ成功として扱う。
 */
// biome-ignore lint/suspicious/noConfusingVoidType: 何も返さないコールバック（`() => void`）もそのまま渡せるようにする
export type StudyApplyOpsResult = void | Promise<boolean>;

/** 操作を渡すときの指定。 */
export interface StudyApplyOpsOptions {
    /** サーバーへ送るまで待つ時間（ミリ秒）。省略すると保存層の既定の間引き。 */
    syncDelayMs?: number;
}

/** 全体の解析を始めるときの指定（「読む」を切って始めるときに使う）。 */
export interface StudyFullStartOptions {
    /** 始められると分かった（設定を確かめ終えた）ときに、深く解析の読みを止める前に呼ぶ。 */
    onCommit?: () => void;
    /**
     * 読みを止め終え、準備を終えたあとも始めてよいか。待つ間に別の操作があれば false を返す。
     */
    isWanted?: () => boolean;
    /** 始めるときに出す通知。始めるときは前の通知を消すので、消したあとに出す。 */
    notice?: Message;
    /**
     * `onCommit` のあと、別の操作に取って代わられたのではなく、始められずに終わったとき（AI の
     * ダウンロードを断った・準備に失敗した・解析する局面が無かった）に呼ぶ。
     */
    onNotStarted?: () => void;
}

/**
 * 読んでいる途中の結果をサーバーへ送るまで待つ時間。途中の結果は数秒ごとに手元へ保存するが、
 * そのたびに送ると読んでいる間ずっと送信が続くので、まとめて送る（局面を移る・止めると、すぐ送る）。
 */
const READING_SYNC_DELAY_MS = 30_000;

/** 内蔵エンジンの識別情報（解析レイヤーの条件に入る）。 */
export interface StudyEngineIdentity {
    kind: StudyLayerSpecInput["engine"]["kind"];
    name: string;
    /** エンジンの版。取れなければ null（アプリの版で代用する）。 */
    version: string | null;
    appVersion: string;
}

/** 深く解析している途中経過（保存はしない。表示だけ）。 */
export interface StudyLiveSearch {
    nodeId: string;
    depth: number | null;
    /** 読みを始めた時刻（`Date.now()`。続けて読むたびに替わる）。 */
    startedAt: number | null;
    /** 読んでいる途中の候補（取れる探索だけ）。 */
    preview: StudyAnalysisResult | null;
    /** 結果を保存する設定。最初の保存より前から、どの AI の読みかを見分けるのに使う。 */
    layer?: StudyLayerRef | null;
    /** 途中経過（info）が届いた（深さを添えない AI もあるので、深さとは別に持つ）。 */
    hasInfo?: boolean;
    /** 読みの進み具合（時間・毎秒の局面数・いま調べている手）。 */
    status?: StudyReadingStatus | null;
    /** この読みの結果に付ける ID（止めたあとに、保存した結果と見分けるのに使う）。 */
    runId?: string | null;
}

/** 最初の途中経過が届いたか（届くまでは、AI の読み込み・エンジンの起動を待っている）。 */
export function hasStudyLiveStarted(live: StudyLiveSearch): boolean {
    return live.preview !== null || live.depth !== null || live.hasInfo === true;
}

/** 解析の設定を変える画面に渡すもの。 */
export interface StudyAnalysisSettingsForm {
    settings: AnalysisSettings;
    onSettingsChange: (settings: AnalysisSettings) => void;
    nnueSelection: NnueSelection;
    onNnueSelectionChange: (selection: NnueSelection) => void;
    presets: PresetConfig[];
    nnueList: NnueMeta[];
    isNnueListLoading: boolean;
    /** 解析に使えるエンジン（Web は内蔵の 1 つだけ。Desktop は、登録した外部エンジンも並ぶ）。 */
    engines: Array<{ id: string; label: string; kind: "internal" | "external" }>;
    /** いま選んでいる解析エンジン。 */
    engineId: string;
    /** いま選んでいるエンジンが、1 局面の探索に使えるスレッド数の上限（分からなければ null）。 */
    maxThreads: number | null;
    onEngineIdChange: (engineId: string) => void;
}

export interface StudyAnalysisSettingsSummary {
    /** 評価関数の名前（外部エンジンはエンジンの名前）。 */
    aiName: string;
    /** 読み方の「読む」「パス」で使うスレッド数（「自動」のときも、実際に使う数）。 */
    threads: number;
}

/** 画面が解析を操作するための窓口。 */
export interface StudyAnalysisController {
    /** 実行中の解析。`full` = 全体、`deep` = いまの局面を深く。 */
    mode: "full" | "deep" | null;
    /** AI の準備中（ダウンロードの確認など）。 */
    isPreparing: boolean;
    /** 全体解析の進み具合。 */
    progress: { completed: number; total: number } | null;
    /**
     * 全体の解析（続きから読めないエンジンの深い読みが深さの上限に届いたときも）を最後まで読み終えた回数。
     * 止めた・エンジンが変わった・保存できずに止めた・読めなかった局面があった、などで終わった回は数えない。
     */
    completedRuns: number;
    /** 深く解析している途中経過。 */
    live: StudyLiveSearch | null;
    /** いまの設定で解析したときの表示名（例: 「RAMU・1 秒」）。解析結果の名前にも使う。 */
    settingsLabel: string;
    /** いまの設定で全体を解析したときの結果の名前（例: 「RAMU・1 手 1 秒」）。画面に出すのはこちら。 */
    settingsName: string;
    /** 「解析の設定」のボタンに添える、いまの設定の要点。 */
    settingsSummary: StudyAnalysisSettingsSummary;
    /** いまの設定で全体を解析したときに、実際に解析する局面の数。 */
    fullTargetCount: number;
    /** いまの設定に当たる全体の解析の結果のうち、未解析のいちばん少ないもの（まだ無ければ null）。 */
    fullTargetLayerId: string | null;
    /** いまの設定に当たる全体の解析の結果すべて（エンジンの版だけが違う結果は、どれも当たる）。 */
    currentSettingsLayerIds: string[];
    /**
     * 続きから解析できる結果（いまのエンジンの版で作り、評価関数がこの端末にあるもの）。版や評価関数の
     * 中身が違うと、同じ設定でも別の結果になる。
     */
    resumableLayerIds: string[];
    /** いまの設定・いまのエンジンの版で全体を解析したときに、実際に解析する局面の数。 */
    fullStartCount: number;
    /** いまの設定・いまのエンジンの版で作った結果（全体を解析すると、その続きになる）。無ければ null。 */
    fullStartLayerId: string | null;
    /**
     * いまの設定で、まだ解析していない局面をすべて解析する。深く解析している途中なら、それを
     * 止めて（そこまでの結果は残る）から始める。
     */
    startFull: (options?: StudyFullStartOptions) => Promise<void>;
    /**
     * 既にある解析結果（レイヤー）の続きを、**その結果と同じ設定**で解析する（「残りを解析」）。
     * 設定の画面に残っている値は使わない。
     */
    resumeLayer: (layerId: string, options?: StudyFullStartOptions) => Promise<void>;
    /**
     * 指定した局面を長い時間で解析する。別の局面を深く解析している途中なら、それを止めて
     * （そこまでの結果は残る）切り替える。
     */
    startDeep: (nodeId: string) => Promise<void>;
    /** 止めた「深く解析」を続きから読める局面。無ければ null。 */
    continuableDeepNodeId: string | null;
    /** 止めた「深く解析」を、その続きから読む。 */
    continueDeep: () => Promise<void>;
    cancel: () => Promise<void>;
    form: StudyAnalysisSettingsForm;
}

interface UseStudyAnalysisOptions {
    doc: StudyDocument;
    /** 文書から作った棋譜ツリー（ノード ID は保存用の `nodeId`）。 */
    tree: KifuTree;
    engineOptions: EngineOption[];
    manifestUrl: string;
    engine: StudyEngineIdentity;
    defaultNnuePresetKey?: string;
    onApplyOps: (ops: StudyOp[], options?: StudyApplyOpsOptions) => StudyApplyOpsResult;
    /** 解析の区切り（完了・中止）。送信待ちをすぐ流すのに使う。 */
    onFlush?: () => void;
    /** 全体の解析を始めたレイヤー（画面はこのレイヤーを表示に切り替える）。 */
    onLayerStarted: (layerId: string) => void;
    /**
     * 1 局面の読み（「読む」）の結果を、そのレイヤーの局面に書いた。読み始めではなく結果で知らせる
     * のは、準備に失敗した・始まる前に別の局面へ移った読みで、前に保存した結果を、いま読んだ結果として
     * 画面に出さないため。
     */
    onDeepResult: (layerId: string, nodeId: string) => void;
    setMessage: (message: Message | null) => void;
    /**
     * 編集できない状態（ログインが切れて、結果を保存できない）。この間は、どの入口からも解析を
     * 始めない。進行中・準備中の解析は止める。
     */
    locked?: boolean;
}

// 失敗時はエンジン・AI の準備の内部の言葉を出さず、これを添える（開いたままのページでアプリが更新されるなどで起きる）。
const RELOAD_HINT = "ページを読み込み直してから、もう一度お試しください。";

type StudyStartRequest =
    | { kind: "full"; options?: StudyFullStartOptions; target?: StudyLayer }
    | { kind: "deep"; nodeId: string };

const formatSeconds = (timeMs: number): string => {
    const seconds = timeMs / 1000;
    return Number.isInteger(seconds) ? `${seconds} 秒` : `${Number(seconds.toFixed(2))} 秒`;
};

export function useStudyAnalysis({
    doc,
    tree,
    engineOptions,
    manifestUrl,
    engine,
    defaultNnuePresetKey,
    onApplyOps,
    onFlush,
    onLayerStarted,
    onDeepResult,
    setMessage,
    locked = false,
}: UseStudyAnalysisOptions): {
    controller: StudyAnalysisController;
    /** AI のダウンロード確認ダイアログ（`MatchNnueDownloadDialog`）に渡す状態。 */
    download: ReturnType<typeof useMatchNnueDownload>;
    /** ダウンロードをやめ、簡易 AI に切り替えて、頼まれていた解析を始める。 */
    switchToSimpleAi: () => void;
} {
    const track = useUsageTracker();
    // 解析の設定は既存の検討モードと同じ保存先を使う（どちらで変えても同じ設定になる）。
    const [storedSettings, setSettings] = useLocalStorage<AnalysisSettings>(
        "shogi-analysis-settings",
        DEFAULT_ANALYSIS_SETTINGS,
    );
    const settings = normalizeAnalysisSettings(storedSettings);
    const [analysisEngineId, setAnalysisEngineId] = useLocalStorage<string>(
        "shogi-analysis-engine",
        engineOptions[0]?.id ?? "wasm",
    );
    const engineOption =
        engineOptions.find((option) => option.id === analysisEngineId) ?? engineOptions[0];
    // 外部の USI エンジンは、評価関数（NNUE）をこちらから渡さない（エンジン自身の設定で決まる）。
    const isExternalEngine = engineOption?.kind === "external";
    /**
     * 解析結果（レイヤー）に残す、エンジンの識別情報。外部エンジンは、表示名が同じ別のエンジンと
     * 結果が混ざらないよう、登録の ID を版の欄に入れる（外部エンジンの版は分からない）。
     */
    const layerEngine = isExternalEngine
        ? {
              kind: "external" as const,
              name: engineOption?.label ?? "external",
              version: engineOption?.id ?? null,
          }
        : { kind: engine.kind, name: engine.name, version: engine.version };

    const nnueContext = useNnueContextOptional();
    const {
        analysisNnueSelection,
        setAnalysisNnueSelection,
        analysisNnueId,
        nnueList,
        isNnueListLoading,
        presetConfigs,
        resolveNnue,
    } = useNnueManager({
        defaultNnueSelection: createDefaultNnueSelection(
            defaultNnuePresetKey ?? DEFAULT_PRESET_KEY,
        ),
        manifestUrl,
        // 対局用のエンジンは持たないので、再起動するものは無い。
        restartEngineForNnue: () => Promise.resolve(),
    });
    const download = useMatchNnueDownload({
        manifestUrl,
        resolveNnue,
        setMessage,
        cancelReason: "解析を始められません",
    });

    const [mode, setMode] = useState<"full" | "deep" | null>(null);
    const [isPreparing, setIsPreparing] = useState(false);
    const [live, setLive] = useState<StudyLiveSearch | null>(null);
    /** 続きから読める読みの、結果を保存する設定（続けて読むときも同じ設定に書く）。 */
    const [deepLayer, setDeepLayer] = useState<StudyLayerRef | null>(null);
    const [completedRuns, setCompletedRuns] = useState(0);
    /** いまの解析で、読めなかった局面があったか（あれば、最後まで進んでも読み終えたことにしない）。 */
    const runFailedRef = useRef(false);
    /** 続きから読める読みを始めたときのスレッド数（スレッド数を変えたら、続きではなく読み直す）。 */
    const [deepThreads, setDeepThreads] = useState<number | null>(null);
    /** 解析の部品（`useEnginePool`）でいま回している解析の種類。1 局面の読みの結果だけを知らせるのに使う。 */
    const runModeRef = useRef<"full" | "deep" | null>(null);
    /**
     * 続きから読めないエンジンで、止めるまで読んでいる 1 局面。解析の部品は読み終えたときにしか結果を
     * 渡さないので、途中の候補を画面に出し、数秒ごとに保存するために、届いた info をここでも集める。
     */
    const unboundedReadRef = useRef<{
        nodeId: string;
        layer: StudyLayerRef;
        /** 途中の結果と、止めたときの結果に付ける ID（同じ探索の結果として比べるため）。 */
        runId: string;
        collector: StudyAnalysisCollector;
        /** 最初の info が届いた時刻。エンジンの用意にかかった時間を、読んだ時間に数えない。 */
        firstInfoAt: number | null;
        tracker: ReturnType<typeof createStudyReadingTracker>;
        /** 途中の候補・進み具合を `PREVIEW_INTERVAL_MS` ごとに画面へ写す。 */
        throttle: ReturnType<typeof createStudyLiveThrottle>;
        progressAt: number;
        progressKey: string | null;
    } | null>(null);
    /** 止めるまで読む 1 局面の読みを手放す（写し待ちの値も捨てる）。 */
    const dropUnboundedRead = (): void => {
        unboundedReadRef.current?.throttle.cancel();
        unboundedReadRef.current = null;
    };

    // 解析は非同期に進むので、結果が届いた時点の最新の文書・コールバックを参照する。
    const latestRef = useRef({ doc, tree, onApplyOps, onFlush, onDeepResult });
    useEffect(() => {
        latestRef.current = { doc, tree, onApplyOps, onFlush, onDeepResult };
    }, [doc, tree, onApplyOps, onFlush, onDeepResult]);

    // 解析の「世代」。準備（AI の確認・ダウンロード）を待っている間に、中止された・画面を離れた・
    // 別の解析が始まったときは、世代が変わっているので続きを実行しない。
    const generationRef = useRef(0);
    const mountedRef = useRef(true);
    const preparingRef = useRef(false);
    /** 準備中の依頼（ダウンロードをやめて簡易 AI に切り替えたとき、同じ依頼をやり直すのに使う）。 */
    const requestRef = useRef<StudyStartRequest | null>(null);
    /** まだ文書へ反映していない解析結果。 */
    const bufferRef = useRef<{ ops: StudyOp[]; timer: ReturnType<typeof setTimeout> | null }>({
        ops: [],
        timer: null,
    });
    const cancelRef = useRef<() => Promise<void>>(async () => {});
    // 編集できない状態か。準備（AI の確認・ダウンロード）を待っている間に変わることがあるので、
    // 非同期の続きからは、ここで最新の値を見る。
    const lockedRef = useRef(locked);
    lockedRef.current = locked;

    /**
     * ためてある解析結果を文書へ反映する。保存できなかったら、`stopOnFailure` が true を返すとき
     * （既定は常に）解析を止める。
     */
    const flushResults = (stopOnFailure: () => boolean = () => true): void => {
        const buffer = bufferRef.current;
        if (buffer.timer !== null) {
            clearTimeout(buffer.timer);
            buffer.timer = null;
        }
        if (buffer.ops.length === 0) return;
        const ops = buffer.ops;
        buffer.ops = [];
        const outcome = latestRef.current.onApplyOps(ops);
        if (outcome instanceof Promise) {
            void outcome.then((saved) => {
                // 保存できなかった理由は呼び出し側が画面に出す。ここでは黙って続けないよう止める。
                if (!saved && mountedRef.current && stopOnFailure()) void cancelRef.current();
            });
        }
    };

    /**
     * 読んでいる途中の結果を保存する。保存できなかったときに止めるのは、`isReading` がまだこの読みを
     * 続けていると答えるときだけ（別の局面の読みを始めていたら、世代が進んでいる）。
     */
    const saveReadingProgress = (
        layer: StudyLayerRef,
        nodeId: string,
        result: StudyAnalysisResult,
        isReading: () => boolean,
    ): void => {
        const generation = generationRef.current;
        const outcome = latestRef.current.onApplyOps(
            [
                { type: "ensureLayer", spec: layer.spec, display: layer.display },
                { type: "putAnalysis", layerId: layer.layerId, nodeId, result },
            ],
            { syncDelayMs: READING_SYNC_DELAY_MS },
        );
        latestRef.current.onDeepResult(layer.layerId, nodeId);
        if (outcome instanceof Promise) {
            void outcome.then((saved) => {
                if (
                    !saved &&
                    mountedRef.current &&
                    generationRef.current === generation &&
                    isReading()
                ) {
                    void cancelRef.current();
                }
            });
        }
    };

    const handlePositionAnalyzed = (completion: StudyAnalysisCompletion): void => {
        const { layer, runtimeNodeId, result } = completion;
        if (!layer || runtimeNodeId === null) return;
        const buffer = bufferRef.current;
        // レイヤーは解析の開始時に作ってあるが、他の端末で消されていても結果を失わないよう確かめる
        // （既にあれば何もしない操作で、送信待ちにも入らない）。まとめる単位ごとに 1 回でよい。
        if (buffer.ops.length === 0) {
            buffer.ops.push({ type: "ensureLayer", spec: layer.spec, display: layer.display });
        }
        buffer.ops.push({
            type: "putAnalysis",
            layerId: layer.layerId,
            nodeId: runtimeNodeId,
            result,
        });
        if (buffer.timer === null) {
            // 止めている途中・止めたあとに保存が失敗しても、止めたあとに始める解析は止めない。
            const generation = generationRef.current;
            buffer.timer = setTimeout(
                () =>
                    flushResults(
                        () => generationRef.current === generation && stoppingRef.current === null,
                    ),
                RESULT_FLUSH_INTERVAL_MS,
            );
        }
    };

    // 研究ノートは、全体の解析・読む・詰み探索とも、設定したスレッド数までに収める。
    const cpuThreads = resolveStudyThreads(settings.studyThreads, engineOption?.maxThreads);
    const batchThreads = splitStudyBatchThreads({
        totalThreads: cpuThreads,
        nativeLimit: engineOption?.batch?.maxParallel,
        maxParallel: engineOption?.maxParallel,
        maxThreads: engineOption?.maxThreads,
    });
    const pool = useEnginePool({
        createClient:
            engineOption?.batch?.createClient ??
            engineOption?.createClient ??
            (() => {
                throw new Error("解析に使えるエンジンがありません");
            }),
        clientKey: engineOption?.id,
        // 外部の USI エンジンは、変則ルールのパスを解釈できない。
        supportsPassRights: engineOption?.kind !== "external",
        materialFallback: engineOption?.kind !== "external",
        threadsPerWorker: batchThreads.threadsPerWorker,
        workerCount: batchThreads.workers,
        releaseWorkersAfterRun: engineOption?.batch !== undefined,
        nnueId: isExternalEngine ? undefined : analysisNnueId,
        onPositionAnalyzed: (analyzed) => {
            let completion = analyzed;
            const read = unboundedReadRef.current;
            if (read && runModeRef.current === "deep" && analyzed.runtimeNodeId === read.nodeId) {
                dropUnboundedRead();
                // 続きから読める探索と同じく、区切りの時間より長く読んでから止めた結果は「済んだ」とする。
                // 最後の info の時間は止めた時刻より前なので、届き始めてからの時間とも比べる。
                const { result } = analyzed;
                const readMs = Math.max(
                    result.timeMs ?? 0,
                    read.firstInfoAt === null ? 0 : Date.now() - read.firstInfoAt,
                );
                const completed = result.completion === "aborted" && readMs >= STUDY_DEEP_TIME_MS;
                completion = {
                    ...analyzed,
                    result: {
                        ...result,
                        runId: read.runId,
                        ...(completed ? { completion: "completed" as const } : {}),
                    },
                };
            }
            handlePositionAnalyzed(completion);
            const { layer, runtimeNodeId } = completion;
            if (runModeRef.current === "deep" && layer && runtimeNodeId !== null) {
                latestRef.current.onDeepResult(layer.layerId, runtimeNodeId);
            }
        },
        onInfo: (_ply: number, event: EngineInfoEvent, nodeId?: string) => {
            if (!nodeId) return;
            // 読みの中身の無い info（外部エンジンの `info string` のログなど）は、読み始めたことにしない。
            const hasProgress =
                event.depth !== undefined ||
                event.scoreCp !== undefined ||
                event.scoreMate !== undefined ||
                event.nodes !== undefined ||
                event.currMove !== undefined;
            if (!hasProgress) return;
            const read = unboundedReadRef.current;
            if (read && read.nodeId === nodeId) {
                read.collector.push(event);
                const now = Date.now();
                read.tracker.push(event, now);
                read.firstInfoAt ??= now;
                read.throttle.request(now);
                if (now - read.progressAt >= PROGRESS_INTERVAL_MS) {
                    read.progressAt = now;
                    // 区切りの時間より長く読んだ途中の結果は「済んだ」として残す（止めずにタブを閉じても
                    // 「済んだ」になるように）。途中では端末の時計を使わず、エンジンが知らせた時間で決める
                    // （時計が飛ぶと、短い読みを「済んだ」にしてしまう）。
                    const interim = read.collector.finish("aborted");
                    const result =
                        interim && (interim.timeMs ?? 0) >= STUDY_DEEP_TIME_MS
                            ? { ...interim, completion: "completed" as const }
                            : interim;
                    const key = result && progressKeyOf(result);
                    if (result && key !== read.progressKey) {
                        read.progressKey = key;
                        saveReadingProgress(
                            read.layer,
                            nodeId,
                            result,
                            () => unboundedReadRef.current === read,
                        );
                    }
                }
            }
            setLive((previous) => {
                if (!previous || previous.nodeId !== nodeId) return previous;
                // 深さの無い info もあるので、届いた深さは次の深さが届くまで残す（読み始めたかの判定にも使う）。
                const depth = event.depth ?? previous.depth;
                return previous.depth !== depth || previous.hasInfo !== true
                    ? { ...previous, depth, hasInfo: true }
                    : previous;
            });
        },
        onComplete: () => {
            dropUnboundedRead();
            // 保存を待たずに終えるので、そのあとに始めた解析は、この保存の失敗で止めない。
            const generation = generationRef.current;
            flushResults(() => generationRef.current === generation);
            if (!runFailedRef.current) setCompletedRuns((count) => count + 1);
            setMode(null);
            setLive(null);
            latestRef.current.onFlush?.();
        },
        onError: (ply, error) => {
            runFailedRef.current = true;
            console.error(`[study] 解析に失敗しました (ply=${ply}):`, error);
            // Desktop の内蔵エンジンは、起動してから最初に読み込んだ評価関数しか使えない。
            if (String(error.cause ?? "").includes("Restart the app to change NNUE")) {
                setMessage({
                    text: "この AI に切り替えるには、アプリの再起動が必要です（内蔵エンジンは、起動してから最初に読み込んだ AI だけを使えます）。",
                    type: "error",
                });
                return;
            }
            setMessage({ text: `解析に失敗した局面があります。${RELOAD_HINT}`, type: "error" });
        },
    });

    // 止めても続きから読める探索は、局面ごとに 1 つの読みを専有するエンジンが要る。外部の USI エンジンは
    // 再開できず、Desktop の内蔵エンジン（同時に 1 つ）は解析の部品と共有するので、止めるまで読み続ける
    // 1 回の探索にする。
    const canResumeDeep =
        engineOption !== undefined &&
        engineOption.kind !== "external" &&
        engineOption.maxParallel !== 1;
    const deep = useStudyDeepSearch({
        createClient: canResumeDeep ? engineOption.createClient : null,
        clientKey: engineOption?.id,
        completedAfterMs: STUDY_DEEP_TIME_MS,
        onResult: (request, result) => {
            handlePositionAnalyzed({
                layer: request.layer,
                runtimeNodeId: request.nodeId,
                ply: latestRef.current.tree.nodes.get(request.nodeId)?.ply ?? 0,
                result,
            });
            latestRef.current.onDeepResult(request.layer.layerId, request.nodeId);
            // 止めるたびの結果なので、まとめずにすぐ反映する。保存できなかったときに止めるのは、まだ
            // この読みを続けているときだけ（止めて別の局面へ移る途中なら、移った先の読みを止めない）。
            const generation = generationRef.current;
            flushResults(() => generationRef.current === generation && deep.isReading(request));
            latestRef.current.onFlush?.();
        },
        onProgress: (request, result) => {
            saveReadingProgress(request.layer, request.nodeId, result, () =>
                deep.isReading(request),
            );
        },
        onError: (message) => {
            console.error("[study] 深く解析できませんでした:", message);
            setMessage({ text: `この局面を読めませんでした。${RELOAD_HINT}`, type: "error" });
        },
    });
    const isDeepSearching = deep.state.phase === "preparing" || deep.state.phase === "running";

    useEffect(() => {
        mountedRef.current = true;
        const buffer = bufferRef.current;
        return () => {
            // 画面を離れたら、準備中の解析は始めない。読み終えていた結果は捨てずに保存する。
            mountedRef.current = false;
            generationRef.current += 1;
            // 写し待ちの途中経過を、画面を離れたあとに写さない。
            unboundedReadRef.current?.throttle.cancel();
            preparingRef.current = false;
            if (buffer.timer !== null) {
                clearTimeout(buffer.timer);
                buffer.timer = null;
            }
            if (buffer.ops.length > 0) {
                const ops = buffer.ops;
                buffer.ops = [];
                void latestRef.current.onApplyOps(ops);
            }
        };
    }, []);

    const nameOf = (selection: NnueSelection): string => {
        if (selection.presetKey) {
            return (
                presetConfigs.find((preset) => preset.presetKey === selection.presetKey)
                    ?.displayName ?? selection.presetKey
            );
        }
        if (selection.nnueId) {
            return nnueList.find((nnue) => nnue.id === selection.nnueId)?.displayName ?? "AI";
        }
        return MATERIAL_AI_NAME;
    };
    const aiName = isExternalEngine
        ? (engineOption?.label ?? "外部エンジン")
        : nameOf(analysisNnueSelection);
    const settingsLabel = `${aiName}・${formatSeconds(settings.batchAnalysisTimeMs)}`;
    const settingsName = `${aiName}・1 手 ${formatSeconds(settings.batchAnalysisTimeMs)}`;
    const settingsSummary: StudyAnalysisSettingsSummary = { aiName, threads: cpuThreads };
    // 全体の解析は評価値と悪手の印に使うので、最善手だけ読む（候補手を並べるのは「読む」の役目）。
    const fullMultiPv = 1;
    // いまの設定に当たる解析結果が既にあれば、その続きから解析する。レイヤーの ID は AI の
    // ファイルを確かめないと決まらないので、ここでは AI（内蔵エンジンは評価関数、外部エンジンは表示名と
    // 登録の ID）と探索の条件で見分ける。
    const isSelectedAi = (layer: StudyLayer): boolean =>
        isExternalEngine ||
        isStudyLayerOfSelectedAi(layer, analysisNnueSelection, nnueList, isNnueListLoading);
    const fullTargetCandidates = doc.layers.filter(
        (layer) =>
            isSelectedAi(layer) &&
            // 表示名が同じでも、エンジンの種類が違えば別の結果（外部エンジンの名前が、
            // 評価関数の名前と同じことがある）。外部エンジンどうしは、登録の ID でも見分ける。
            layer.spec.engine.kind === layerEngine.kind &&
            (!isExternalEngine || layer.spec.engine.version === layerEngine.version) &&
            // 内蔵エンジンは評価関数の中身で見分けるので、表示名（あとから変えられる）は比べない。
            (!isExternalEngine || layer.display.label === settingsLabel) &&
            layer.spec.limits.timeMs === settings.batchAnalysisTimeMs &&
            layer.spec.limits.depth === settings.batchAnalysisDepth &&
            layer.spec.multiPv === fullMultiPv,
    );
    // エンジンの版は比べないので、版の違う同じ設定の結果が複数当てはまることがある。未解析のいちばん
    // 少ない結果を採り、同じなら新しく足した（あとに並ぶ）結果を採る。
    let fullTargetLayer: StudyLayer | undefined;
    let fullTargetCount = countStudyUnanalyzed(doc, null);
    for (const layer of fullTargetCandidates) {
        const unanalyzed = countStudyUnanalyzed(doc, layer.id);
        if (fullTargetLayer === undefined || unanalyzed <= fullTargetCount) {
            fullTargetLayer = layer;
            fullTargetCount = unanalyzed;
        }
    }

    // 続きから解析できるのは、いまのエンジン（同じ版）で作った結果だけ。版の取れないエンジンの版の
    // 決め方は、解析を始めるときの規則（`buildStudyLayerSpec`）にそろえる。
    const currentSpecEngine = buildStudyLayerSpec({
        engine: layerEngine,
        appVersion: engine.appVersion,
        nnue: null,
        limits: { timeMs: null, depth: null, nodes: null },
        multiPv: 1,
    }).engine;
    const isCurrentEngineLayer = (layer: StudyLayer): boolean =>
        layer.spec.engine.kind === currentSpecEngine.kind &&
        layer.spec.engine.name === currentSpecEngine.name &&
        layer.spec.engine.version === currentSpecEngine.version;
    // プリセットがこの端末に無いと、どの評価関数で解析するかは用意するまで分からない（プリセットの
    // 中身が変わっていれば別の結果になる）。そのときは、続きになる結果を決めない。
    const selectedAiIsKnown =
        isExternalEngine ||
        (analysisNnueSelection.presetKey
            ? nnueList.some((nnue) => nnue.presetKey === analysisNnueSelection.presetKey)
            : analysisNnueSelection.nnueId
              ? nnueList.some((nnue) => nnue.id === analysisNnueSelection.nnueId)
              : true);
    // 続きから解析できるのは、いまのエンジンの版で作り、評価関数がこの端末にある結果だけ（無ければ、
    // 用意した評価関数の中身が保存時と違うかもしれず、同じ結果の続きと言えない）。
    const isResumableLayer = (layer: StudyLayer): boolean =>
        isCurrentEngineLayer(layer) &&
        isStudyLayerEvaluationAvailable(layer, nnueList, isExternalEngine);
    // 全体を解析すると、選んでいる AI で作る結果の続きになる（候補は選んでいる AI の中身で絞ってある）。
    const fullStartLayer = fullTargetCandidates
        .filter(
            (layer) =>
                selectedAiIsKnown &&
                isCurrentEngineLayer(layer) &&
                layer.spec.limits.nodes === null &&
                (!(isExternalEngine || layer.spec.evaluation.nnueSha256 === null) ||
                    isEmptyStudyEvaluation(layer.spec.evaluation)),
        )
        .reduce<StudyLayer | undefined>(
            (best, layer) =>
                best === undefined ||
                countStudyUnanalyzed(doc, layer.id) <= countStudyUnanalyzed(doc, best.id)
                    ? layer
                    : best,
            undefined,
        );
    const fullStartCount = countStudyUnanalyzed(doc, fullStartLayer?.id ?? null);

    /** AI を準備し、解析レイヤーを決める。準備できなければ null（理由は画面に出す）。 */
    const prepareLayer = async (
        selection: NnueSelection,
        limits: { timeMs: number; depth: number },
        multiPv: number,
    ): Promise<{ layer: StudyLayerRef; resolved: ResolvedNnue | null } | null> => {
        let resolved: ResolvedNnue | null = null;
        let meta: NnueMeta | null = null;
        try {
            // 外部エンジンには評価関数を渡さないので、用意もしない。
            if (!isExternalEngine) {
                if (!(await download.ensureMatchNnue([selection]))) return null;
                resolved = await resolveNnue(selection);
                if (resolved) {
                    meta = (await nnueContext?.storage.getMeta(resolved.nnueId)) ?? null;
                }
            }
        } catch (error) {
            console.error("[study] AI を準備できませんでした:", error);
            setMessage({
                text: `AI を準備できず、解析を始められません。${RELOAD_HINT}`,
                type: "error",
            });
            return null;
        }
        const isInternal = !isExternalEngine;
        try {
            const layer = buildStudyLayerRefFromNnue({
                engine: layerEngine,
                appVersion: engine.appVersion,
                resolved,
                meta,
                fallbackName: isInternal ? MATERIAL_AI_NAME : engineOption?.label,
                limits,
                multiPv,
            });
            return { layer, resolved };
        } catch (error) {
            console.error("[study] 解析の設定を作れませんでした:", error);
            setMessage({ text: `解析を始められません。${RELOAD_HINT}`, type: "error" });
            return null;
        }
    };

    /** レイヤーを文書に足せるか（1 つのノートに持てる数の上限）。 */
    const canUseLayer = (layerId: string): boolean => {
        const current = latestRef.current.doc;
        if (current.layers.some((item) => item.id === layerId)) return true;
        if (current.layers.length < STUDY_LIMITS.layersPerStudy) return true;
        setMessage({
            text: `解析の設定は 1 つのノートに ${STUDY_LIMITS.layersPerStudy} 種類までです。`,
            type: "error",
        });
        return false;
    };

    const run = (
        jobs: AnalysisJob[],
        prepared: { layer: StudyLayerRef; resolved: ResolvedNnue | null },
        multiPv: number,
        nextMode: "full" | "deep",
    ): void => {
        // 画面側の無効化だけに頼らず、ここでも確かめる（結果を保存できない解析は始めない）。
        if (lockedRef.current) return;
        const { layer, resolved } = prepared;
        // 設定（レイヤー）は、ここでは文書に作らない。最初の結果を反映するときに一緒に作る
        // （`handlePositionAnalyzed`）。始めてすぐ中止したときに、結果が 1 件も無い設定が
        // 一覧に残らないようにするため。結果を保存できなかったら `flushResults` が解析を止める。
        if (nextMode === "full") {
            onLayerStarted(layer.layerId);
            dropUnboundedRead();
        }
        runModeRef.current = nextMode;
        setMode(nextMode);
        // 全体解析は一括、深い解析（続きから読めないときの、止めるまで読み続ける読み）は 1 局面として数える
        track("analysis_start", { kind: nextMode === "full" ? "batch" : "single" });
        runFailedRef.current = false;
        pool.start(jobs, {
            nnueId: resolved?.nnueId ?? null,
            layerStacks: resolved?.layerStacks,
            fvScale: resolved?.fvScale,
            multiPv,
            layer,
            // 1 局面だけの深い解析は、1 つのエンジンに深く解析のスレッド数を当てる。
            ...(nextMode === "deep"
                ? {
                      workerCount: 1,
                      threadsPerWorker: cpuThreads,
                  }
                : {}),
        });
    };

    /** 解析のエンジンは、玉の無い側がある局面を読めない。読めなければ知らせて true を返す。 */
    const rejectWithoutKing = (): boolean => {
        const { tree: currentTree } = latestRef.current;
        const root = currentTree.nodes.get(currentTree.rootId);
        if (!root || sidesWithoutKing(root.positionAfter).length === 0) return false;
        setMessage({
            text: "玉の無い局面は解析できません。",
            type: "warning",
        });
        return true;
    };

    /**
     * 準備から開始までを 1 つの世代として実行する。準備を待つ間に中止・離脱・別の解析の開始が
     * あれば `isCurrent()` が false になるので、そこで止める。
     */
    const withPreparation = async (
        request: StudyStartRequest,
        task: (isCurrent: () => boolean) => Promise<void>,
        /** 直前に `cancel` を待ち終えた（描画前なので、実行中かの state はまだ古い値のまま）。 */
        afterCancel = false,
        notice: Message | null = null,
    ): Promise<void> => {
        if (!afterCancel && (pool.isRunning || isDeepSearching)) return;
        if (preparingRef.current || !mountedRef.current) return;
        if (lockedRef.current) return;
        if (rejectWithoutKing()) return;
        const generation = generationRef.current + 1;
        generationRef.current = generation;
        preparingRef.current = true;
        requestRef.current = request;
        setIsPreparing(true);
        try {
            setMessage(notice);
            await task(() => mountedRef.current && generationRef.current === generation);
        } finally {
            if (generationRef.current === generation) {
                preparingRef.current = false;
                requestRef.current = null;
                if (mountedRef.current) setIsPreparing(false);
            }
        }
    };

    /**
     * 全体を解析する。`target` を渡すと、設定の画面の値ではなく、その解析結果（レイヤー）と
     * 同じ探索の条件で、その続きを解析する。
     */
    const startFullWith = (
        selection: NnueSelection,
        target?: StudyLayer,
        afterCancel = false,
        options?: StudyFullStartOptions,
    ): Promise<void> =>
        withPreparation(
            { kind: "full", options, target },
            async (isCurrent) => {
                // 別の操作に取って代わられたのではなく、始められずに終わったことを知らせる。
                const notStarted = (): void => {
                    if (isCurrent()) options?.onNotStarted?.();
                };
                const limits = {
                    timeMs: target?.spec.limits.timeMs ?? settings.batchAnalysisTimeMs,
                    depth: target?.spec.limits.depth ?? settings.batchAnalysisDepth,
                };
                const multiPv = target?.spec.multiPv ?? fullMultiPv;
                const prepared = await prepareLayer(selection, limits, multiPv);
                if (!isCurrent() || lockedRef.current) return;
                // 準備（AI の読み込み）を待つ間に、「読む」を入れ直すなどの操作があれば始めない。
                if (options?.isWanted && !options.isWanted()) return;
                if (!prepared) {
                    notStarted();
                    return;
                }
                if (target && prepared.layer.layerId !== target.id) {
                    // AI のファイルや版が違うと、同じ設定の続きにならない。別の結果を黙って作らない。
                    setMessage({
                        text: `「${studyLayerName(target, doc.layers)}」と同じ条件の AI を用意できないため、続きを解析できません。「設定を変える」から、解析する設定を選び直してください。`,
                        type: "error",
                    });
                    notStarted();
                    return;
                }
                if (!canUseLayer(prepared.layer.layerId)) {
                    notStarted();
                    return;
                }
                const current = latestRef.current;
                const results =
                    current.doc.layers.find((item) => item.id === prepared.layer.layerId)
                        ?.results ?? {};
                const jobs: AnalysisJob[] = collectTreeAnalysisJobs(current.tree, {
                    includeRoot: true,
                    // 中断した結果しか無い局面は、もう一度解析する。
                    isAnalyzed: (node) =>
                        Object.hasOwn(results, node.id) &&
                        results[node.id].completion === "completed",
                }).map((job) => ({
                    ply: job.ply,
                    sfen: current.tree.startSfen,
                    moves: job.moves,
                    timeMs: limits.timeMs,
                    depth: limits.depth,
                    nodeId: job.nodeId,
                    sideToMove: job.sideToMove,
                }));
                if (jobs.length === 0) {
                    // 解析済みの設定を選び直しただけ。表示をそのレイヤーに切り替える（始めないので、
                    // 始めるときの通知は消す）。
                    onLayerStarted(prepared.layer.layerId);
                    if (options?.notice) setMessage(null);
                    notStarted();
                    return;
                }
                // 止めてある「深く解析」の読みは手放す（全体の解析と同時にエンジンを持ち続けない）。
                await deep.release();
                if (!isCurrent() || lockedRef.current) return;
                if (options?.isWanted && !options.isWanted()) return;
                run(jobs, prepared, multiPv, "full");
            },
            afterCancel,
            options?.notice ?? null,
        );

    /** 解析結果（レイヤー）を作ったときの AI の選択。このブラウザで分からなければ null。 */
    const selectionOfLayer = (layer: StudyLayer): NnueSelection | null => {
        const sha256 = layer.spec.evaluation.nnueSha256;
        if (sha256 === null) return MATERIAL_SELECTION;
        if (layer.display.presetKey) return { presetKey: layer.display.presetKey, nnueId: null };
        const stored = nnueList.find((nnue) => nnue.contentHashSha256.toLowerCase() === sha256);
        return stored ? { presetKey: null, nnueId: stored.id } : null;
    };

    const resumeLayer = async (layerId: string, options?: StudyFullStartOptions): Promise<void> => {
        if (lockedRef.current) return;
        const target = latestRef.current.doc.layers.find((layer) => layer.id === layerId);
        if (!target) return;
        // 続きは、その結果を作ったエンジンで解析する。いま選んでいるエンジンが違うときは、
        // 黙って別のエンジンで試さず、選び直してもらう。
        const targetIsExternal = target.spec.engine.kind === "external";
        const sameEngine = targetIsExternal
            ? isExternalEngine && target.spec.engine.version === layerEngine.version
            : !isExternalEngine;
        if (!sameEngine) {
            setMessage({
                text: targetIsExternal
                    ? `「${studyLayerName(target, doc.layers)}」は外部エンジン「${target.spec.engine.name}」の結果です。解析の設定でそのエンジンを選んでから、もう一度お試しください。`
                    : `「${studyLayerName(target, doc.layers)}」は内蔵エンジンの結果です。解析の設定で内蔵エンジンを選んでから、もう一度お試しください。`,
                type: "error",
            });
            return;
        }
        const selection = selectionOfLayer(target);
        if (selection === null) {
            setMessage({
                text: `「${studyLayerName(target, doc.layers)}」で使った AI がこの端末に無いため、続きを解析できません。「設定を変える」から、解析する設定を選び直してください。`,
                type: "error",
            });
            return;
        }
        await afterStoppingDeep(
            (afterCancel) => startFullWith(selection, target, afterCancel, options),
            options,
        );
    };

    /**
     * 深く解析している途中なら、止め終わってから `start` を呼ぶ。止め終わるまでに別の中止・開始
     * （エンジンの切り替えも）があれば世代が変わるので、止める前に押された開始は取りやめる。
     */
    const afterStoppingDeep = async (
        start: (afterCancel: boolean) => Promise<void>,
        options?: StudyFullStartOptions,
    ): Promise<void> => {
        // 始められないと分かっている局面では、「読む」を切らない。
        if (rejectWithoutKing()) return;
        options?.onCommit?.();
        const deepActive =
            activeMode === "deep" || (preparingRef.current && requestRef.current?.kind === "deep");
        if (!deepActive) return start(false);
        const stopped = cancel();
        const generation = generationRef.current;
        await stopped;
        if (!mountedRef.current) return;
        if (generationRef.current !== generation) {
            // エンジンが変わった、などで取りやめた。画面の操作で取って代わられたかは、受け取る側が
            // `isWanted` で見分ける。
            options?.onNotStarted?.();
            return;
        }
        if (options?.isWanted && !options.isWanted()) return;
        await start(true);
    };

    const startDeepWith = (
        nodeId: string,
        selection: NnueSelection,
        afterCancel = false,
    ): Promise<void> =>
        withPreparation(
            { kind: "deep", nodeId },
            async (isCurrent) => {
                const limits = { timeMs: STUDY_DEEP_TIME_MS, depth: STUDY_DEEP_DEPTH };
                const multiPv = Math.min(STUDY_LIMITS.multiPv, Math.max(1, settings.deepMultiPv));
                const prepared = await prepareLayer(selection, limits, multiPv);
                if (!isCurrent() || !prepared || lockedRef.current) return;
                if (!canUseLayer(prepared.layer.layerId)) return;
                const current = latestRef.current;
                const node = current.tree.nodes.get(nodeId);
                if (!node) return;
                const moves: string[] = [];
                for (const id of studyPathTo(current.tree, nodeId)) {
                    const move = current.tree.nodes.get(id)?.usiMove;
                    if (move) moves.push(move);
                }
                if (canResumeDeep && studyLineFitsPassLimit(current.tree.startSfen, moves)) {
                    const passRights = studyPassRightsForLine(current.tree.startSfen, moves);
                    setDeepLayer(prepared.layer);
                    setDeepThreads(cpuThreads);
                    const started = await deep.start({
                        nodeId,
                        sfen: current.tree.startSfen,
                        moves,
                        sideToMove: node.positionAfter.turn,
                        loadOptions: passRights ? { passRights } : undefined,
                        layer: prepared.layer,
                        setup: {
                            nnueId: prepared.resolved?.nnueId ?? null,
                            layerStacks: prepared.resolved?.layerStacks,
                            fvScale: prepared.resolved?.fvScale,
                            materialFallback: true,
                            multiPv,
                            threads: cpuThreads,
                            hashMb: engineOption?.deepReadHashMb,
                        },
                    });
                    if (started) {
                        // 準備を待つ間に止められていたら、読みは始まらずに止まっている。
                        if (!isCurrent()) return;
                        track("analysis_start", { kind: "single" });
                        return;
                    }
                    // 続きから読める探索が使えないと分かったら、止めるまで読み続ける 1 回の探索に切り替える。
                    if (!isCurrent() || lockedRef.current) return;
                }
                const startedAt = Date.now();
                const runId = crypto.randomUUID();
                dropUnboundedRead();
                const read: NonNullable<typeof unboundedReadRef.current> = {
                    nodeId,
                    layer: prepared.layer,
                    runId,
                    collector: createStudyAnalysisCollector({
                        runId,
                        sideToMove: node.positionAfter.turn,
                        execution: {
                            threads: cpuThreads,
                            parallelWorkers: 1,
                        },
                    }),
                    firstInfoAt: null,
                    tracker: createStudyReadingTracker(),
                    // 最初の値は待たずに写す（読み始めの欄が空のままにならないように）。
                    throttle: createStudyLiveThrottle(() => {
                        if (unboundedReadRef.current !== read) return;
                        const preview = read.collector.finish("aborted");
                        const status = read.tracker.status(0);
                        setLive((previous) =>
                            !previous || previous.nodeId !== read.nodeId
                                ? previous
                                : { ...previous, preview: preview ?? previous.preview, status },
                        );
                    }, PREVIEW_INTERVAL_MS),
                    progressAt: startedAt,
                    progressKey: null,
                };
                unboundedReadRef.current = read;
                setLive({
                    nodeId,
                    depth: null,
                    startedAt,
                    preview: null,
                    layer: prepared.layer,
                    runId,
                });
                run(
                    [
                        {
                            ply: node.ply,
                            sfen: current.tree.startSfen,
                            moves,
                            timeMs: STUDY_UNBOUNDED_READ_TIME_MS,
                            depth: limits.depth,
                            nodeId,
                            sideToMove: node.positionAfter.turn,
                        },
                    ],
                    prepared,
                    multiPv,
                    "deep",
                );
            },
            afterCancel,
        );

    const startDeep = async (nodeId: string): Promise<void> => {
        if (activeMode !== "deep") return startDeepWith(nodeId, analysisNnueSelection);
        // 深く解析している読みは 1 つだけにする。止めた読みの結果は「途中まで」として残る。
        // `cancel` は世代を同期で進めるので、止め終わるまでに別の中止・開始があれば世代が変わる。
        const stopped = cancel();
        const generation = generationRef.current;
        await stopped;
        if (!mountedRef.current || generationRef.current !== generation) return;
        await startDeepWith(nodeId, analysisNnueSelection, true);
    };

    /**
     * 止めている途中の処理。止め終わる前にもう一度止めたら、同じ処理の終わりを待つ（2 回目の
     * `pool.cancel` は止めるものが無いのですぐ戻り、1 回目の後始末が後から始めた解析の状態を消すため）。
     */
    const stoppingRef = useRef<Promise<void> | null>(null);
    const cancel = (): Promise<void> => {
        // 準備中の解析も、ここで無効にする。世代は同期で進める（呼び出し側は直後の世代を覚えて、
        // 止め終わるまでに別の中止・開始があったかを見分ける）。
        generationRef.current += 1;
        preparingRef.current = false;
        requestRef.current = null;
        if (mountedRef.current) setIsPreparing(false);
        // 待っていた準備は取りやめたので、AI のダウンロードの確認も閉じる（承認しても始まらない）。
        closeDownloadPromptRef.current();
        if (stoppingRef.current) return stoppingRef.current;
        const stopping = (async () => {
            // 深く解析している読みは、続きから読めるよう止めるだけにする（止めた時点の結果は保存される）。
            await deep.stop();
            // 止めた探索は、そこまでの結果が「中断」として `onPositionAnalyzed` に届く。
            await pool.cancel();
            dropUnboundedRead();
            // 止めている途中なので、保存できなくても止め直さない（止め直すと、このあとに始める読みを
            // 取り消してしまう）。
            flushResults(() => false);
            if (!mountedRef.current) return;
            setMode(null);
            setLive(null);
            latestRef.current.onFlush?.();
        })().finally(() => {
            stoppingRef.current = null;
        });
        stoppingRef.current = stopping;
        return stopping;
    };
    cancelRef.current = cancel;

    // 解析エンジンを切り替えたら（別のタブ・画面での切り替えも含む）、準備中・実行中の解析は止める。
    // 続けると、古いエンジンで探索しているのに、新しいエンジンの条件（パスを解釈できるか、など）で
    // 扱うことになる。
    const isAnalysisRunningRef = useRef(pool.isRunning);
    useEffect(() => {
        isAnalysisRunningRef.current = pool.isRunning;
    }, [pool.isRunning]);
    const engineOptionId = engineOption?.id;
    const startedEngineIdRef = useRef(engineOptionId);
    useEffect(() => {
        if (startedEngineIdRef.current === engineOptionId) return;
        startedEngineIdRef.current = engineOptionId;
        // 読みを止め終わるのを待って始めようとしている解析は、切り替える前のエンジンの条件で
        // 始めることになるので取りやめる。
        if (stoppingRef.current) generationRef.current += 1;
        // 準備中の全体の解析は始めずに終わる。「読む」を切って始めようとしていたなら、画面が
        // 入れ直せるよう知らせる（画面の操作で取って代わられたかは、受け取る側が見分ける）。
        const request = requestRef.current;
        if (preparingRef.current && request?.kind === "full") request.options?.onNotStarted?.();
        if (preparingRef.current || isAnalysisRunningRef.current) {
            void cancelRef.current();
            setMessage({ text: "解析エンジンが変わったため、解析を止めました。", type: "error" });
        }
    }, [engineOptionId, setMessage]);

    const switchToSimpleAi = (): void => {
        const request = requestRef.current;
        // 確認ダイアログを閉じる（待っていた準備は「ダウンロードしない」で終わる）。
        generationRef.current += 1;
        preparingRef.current = false;
        requestRef.current = null;
        download.cancel();
        setAnalysisNnueSelection(MATERIAL_SELECTION);
        setIsPreparing(false);
        if (!request || lockedRef.current) return;
        if (request.kind === "full" && request.target) {
            // 残りを解析は、その結果と同じ AI でないと続きにならない。簡易 AI で別の結果を作らない。
            setMessage({
                text: `簡易 AI に切り替えました。「${studyLayerName(request.target, doc.layers)}」の続きは同じ AI でないと解析できないため、解析は始めていません。`,
                type: "warning",
            });
            request.options?.onNotStarted?.();
            return;
        }
        // 選択の保存を待たず、簡易 AI を指定して同じ依頼をやり直す。閉じたダイアログの後始末
        // （AI の確認の終了）が済んでから始めるよう、次のタスクに回す。
        setTimeout(() => {
            if (!mountedRef.current) return;
            void (request.kind === "full"
                ? startFullWith(MATERIAL_SELECTION, undefined, false, request.options)
                : startDeepWith(request.nodeId, MATERIAL_SELECTION));
        }, 0);
    };

    // 編集できなくなったら、進行中・準備中の解析を止める（結果を保存できないため）。AI の
    // ダウンロードの確認を待っていたら、それも閉じる（待っていなければ、何も出さない）。
    const closeDownloadPromptRef = useRef<() => void>(() => {});
    closeDownloadPromptRef.current = () => {
        if (download.presets.length > 0) download.cancel();
    };
    useEffect(() => {
        if (!locked) return;
        closeDownloadPromptRef.current();
        void cancelRef.current();
    }, [locked]);
    // ダウンロードの情報を取りに行く間に取りやめると、確認はそのあとで開く。待っている準備が
    // 無ければ閉じる（承認しても解析は始まらない）。
    const onDownloadPrompt = useEffectEvent((): void => {
        if (!preparingRef.current) closeDownloadPromptRef.current();
    });
    const downloadPromptOpen = download.presets.length > 0;
    useEffect(() => {
        if (downloadPromptOpen) onDownloadPrompt();
    }, [downloadPromptOpen]);

    // 止めた読みのエンジンは、読み始めたときのスレッド数のまま。スレッド数を変えたら続きを読まない。
    const canContinueDeep =
        deep.state.phase === "paused" && deep.state.canContinue && deepThreads === cpuThreads;
    const continueDeep = async (): Promise<void> => {
        if (lockedRef.current || pool.isRunning || isDeepSearching || preparingRef.current) return;
        if (!canContinueDeep) return;
        await deep.resume();
    };

    const activeMode = pool.isRunning ? mode : isDeepSearching ? "deep" : null;
    const deepLive =
        isDeepSearching && deep.state.nodeId !== null
            ? {
                  nodeId: deep.state.nodeId,
                  depth: deep.state.depth,
                  startedAt: deep.state.startedAt,
                  preview: deep.state.preview,
                  status: deep.state.status,
                  runId: deep.state.runId,
                  layer: deepLayer,
              }
            : null;
    return {
        controller: {
            mode: activeMode,
            isPreparing,
            progress:
                activeMode === "full" && pool.progress
                    ? { completed: pool.progress.completed, total: pool.progress.total }
                    : null,
            completedRuns,
            live: activeMode === "deep" ? (deepLive ?? live) : null,
            settingsLabel,
            settingsName,
            settingsSummary,
            fullTargetCount,
            fullTargetLayerId: fullTargetLayer?.id ?? null,
            currentSettingsLayerIds: fullTargetCandidates.map((layer) => layer.id),
            resumableLayerIds: doc.layers.filter(isResumableLayer).map((layer) => layer.id),
            fullStartCount,
            fullStartLayerId: fullStartLayer?.id ?? null,
            startFull: (options) =>
                afterStoppingDeep(
                    (afterCancel) =>
                        startFullWith(analysisNnueSelection, undefined, afterCancel, options),
                    options,
                ),
            resumeLayer,
            startDeep,
            continuableDeepNodeId: canContinueDeep ? deep.state.nodeId : null,
            continueDeep,
            cancel,
            form: {
                settings,
                onSettingsChange: setSettings,
                nnueSelection: analysisNnueSelection,
                onNnueSelectionChange: setAnalysisNnueSelection,
                presets: presetConfigs,
                nnueList,
                isNnueListLoading,
                engines: engineOptions.map((option) => ({
                    id: option.id,
                    label: option.label,
                    kind:
                        option.kind === "external" ? ("external" as const) : ("internal" as const),
                })),
                engineId: engineOption?.id ?? "",
                maxThreads: engineOption?.maxThreads ?? null,
                onEngineIdChange: setAnalysisEngineId,
            },
        },
        download,
        switchToSimpleAi,
    };
}
