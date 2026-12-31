/**
 * 研究ノートの解析の実行。
 *
 * 既存の検討モードと同じ部品（エンジンのプール、NNUE の解決、AI のダウンロード確認、
 * 解析の設定の保存先）を使い、結果を研究ノートの操作（`ensureLayer` / `putAnalysis`）にして流す。
 * 解析を始めた時点の設定から解析レイヤーを決め、その探索の結果に最後まで付けて運ぶ。
 */

import type { StudyBookReading } from "@shogi/app-core";
import {
    buildStudyLayerRefFromNnue,
    buildStudyLayerSpec,
    buildStudyLayerSpecV2,
    createDefaultNnueSelection,
    createStudyAnalysisCollector,
    DEFAULT_PRESET_KEY,
    isStudyPassMove,
    isStudyResultUnset,
    isStudyUsiMove,
    type KifuTree,
    latestPresetMeta,
    legacyStudyMode,
    type NnueMeta,
    type NnueSelection,
    type PresetConfig,
    type ResolvedNnue,
    STUDY_DEEP_DEPTH,
    STUDY_DEEP_TIME_MS,
    STUDY_LIMITS,
    type StudyAnalysisCollector,
    type StudyAnalysisCompletion,
    type StudyAnalysisResult,
    type StudyDocument,
    type StudyLayer,
    type StudyLayerRef,
    type StudyLayerSpecInput,
    type StudyOp,
    studyAiKey,
    studyConversionDisplay,
    studyLayerId,
    studyLineFitsPassLimit,
    studyPassRightsForLine,
} from "@shogi/app-core";
import type { EngineInfoEvent } from "@shogi/engine-client";
import { isEngineCommandError } from "@shogi/engine-client";
import { t } from "@shogi/i18n";
import {
    type Dispatch,
    type SetStateAction,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { flushSync } from "react-dom";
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
import { studyBookRecorder, trackStudyEngine } from "./studyBookRecording";
import {
    createStudyLiveThrottle,
    createStudyReadingTracker,
    type StudyReadingStatus,
} from "./studyReadingProgress";
import { chooseStudyDisplayLayer, isSameStudyAi, studyPathTo } from "./studyView";
import {
    PREVIEW_INTERVAL_MS,
    PROGRESS_INTERVAL_MS,
    progressKeyOf,
    useStudyDeepSearch,
} from "./useStudyDeepSearch";
import { fetchStudyLegalMoves, type StudyFetchLegalMoves } from "./useStudyMoveEditing";

/**
 * 続きから読めないエンジンで「読む」ときの探索時間。止めるか局面を移るまで 1 回の探索で読み続けるが、
 * 解析の部品は深さの上限と時間で探索を指定するので、時間をごく長くする。
 */
const STUDY_UNBOUNDED_READ_TIME_MS = 24 * 60 * 60 * 1000;
/** 「読む」（1 局面の読み）の結果を保存する設定か。 */
export function isStudyAutoReadLayer(layer: Pick<StudyLayer, "spec">): boolean {
    return legacyStudyMode(layer) === "read";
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
    presets: readonly PresetConfig[] = [],
): boolean {
    const nnue = selectedNnue(selection, nnueList, isNnueListLoading, presets);
    if (nnue === undefined || layer.spec.engine.kind === "external") return false;
    const spec = buildStudyLayerSpec({
        engine: { kind: "wasm", name: "rshogi", version: "" },
        appVersion: "",
        nnue,
        limits: {},
        multiPv: 1,
    });
    return isSameStudyAi(layer, { spec });
}

function selectedNnue(
    selection: NnueSelection,
    list: readonly NnueMeta[],
    loading: boolean,
    presets: readonly PresetConfig[],
): StudyLayerSpecInput["nnue"] | undefined {
    const { presetKey, nnueId } = selection;
    if (!presetKey && !nnueId) return null;
    if (loading) return undefined;
    const meta = presetKey
        ? latestPresetMeta(list, presetKey)
        : list.find((item) => item.id === nnueId);
    if (meta)
        return meta.fvScale === undefined
            ? undefined
            : {
                  sha256: meta.contentHashSha256,
                  fvScale: meta.fvScale,
                  progressSha256: meta.progressCoefficientsSha256,
                  layerStacks: meta.layerStacks,
              };
    const preset = presets.find((item) => item.presetKey === presetKey);
    return preset?.sha256
        ? {
              sha256: preset.sha256,
              fvScale: preset.recommendedFvScale,
              progressSha256: preset.progressCoefficients?.sha256,
              layerStacks: preset.layerStacks,
          }
        : undefined;
}

/**
 * 解析結果の AI の名前（評価関数の名前。外部エンジンはエンジンの名前）。
 * 駒得だけで評価する内蔵の AI は、保存した名前（作った時点の日本語）ではなく表示言語の名前にする。
 */
export function studyLayerAiName(layer: Pick<StudyLayer, "display" | "spec">): string {
    const { spec } = layer;
    if (spec.engine.kind !== "external" && spec.evaluation.nnueSha256 === null) {
        return t("study.analysis.materialAiLabel");
    }
    return studyConversionDisplay(layer).label;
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

/** 全体の解析を始めるときの指定。 */
export interface StudyFullStartOptions {
    draft?: Pick<StudyAnalysisSettingsForm, "settings" | "nnueSelection" | "engineId"> & {
        /** 設定の画面で AI を選び直した（選び直していなければ、解析の AI の選択に従う） */
        nnueChosen?: boolean;
    };
    /**
     * 読みを止め終え、準備を終えたあとも始めてよいか。待つ間に別の操作があれば false を返す。
     */
    isWanted?: () => boolean;
    /** 止めた全体の解析の続きか。利用状況の記録では、新しく始めた解析として数えない。 */
    resumed?: boolean;
}

/** 開いている局面を読み始めるときの指定。 */
export interface StudyDeepStartOptions {
    /** 利用者が AI のダウンロードを断って、始めずに終わったときに呼ぶ。 */
    onDeclined?: () => void;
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
    /** この読みを始めたときのスレッド数。 */
    threads?: number | null;
    /** 候補とは別に届く、読んでいる段・時間・局面数・速度。 */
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
    builtinEngine: StudyEngineIdentity;
    settings: AnalysisSettings;
    onSettingsChange: (settings: AnalysisSettings) => void;
    nnueSelection: NnueSelection;
    onNnueSelectionChange: (selection: NnueSelection) => void;
    presets: PresetConfig[];
    nnueList: NnueMeta[];
    isNnueListLoading: boolean;
    /** 配布一覧を取得中か（選んでいる配布 AI が一覧に無いときの表示に使う） */
    isPresetsLoading?: boolean;
    /** 解析に使えるエンジン（Web は内蔵の 1 つだけ。Desktop は、登録した外部エンジンも並ぶ）。 */
    engines: Array<{
        id: string;
        label: string;
        kind: "internal" | "external";
        maxThreads?: number;
    }>;
    /** いま選んでいる解析エンジン。 */
    engineId: string;
    /** いま選んでいるエンジンが、1 局面の探索に使えるスレッド数の上限（分からなければ null）。 */
    maxThreads: number | null;
    onEngineIdChange: (engineId: string, forFullStart?: boolean) => void;
}

export interface StudyAnalysisSettingsSummary {
    /** 評価関数の名前（外部エンジンはエンジンの名前）。 */
    aiName: string;
    /** 読み方の「読む」「パス」で使うスレッド数（「自動」のときも、実際に使う数）。 */
    threads: number;
}

/** 画面が解析を操作するための窓口。 */
export interface StudyAnalysisController {
    /** 全体の解析の終了理由。保存状態や、後から表示される別の通知とは区別する。 */
    fullOutcome?: {
        kind: "completed" | "interrupted" | "failed";
        detail: string;
        saveFailed?: boolean;
    };
    /** 実行中の解析。`full` = 全体、`deep` = いまの局面を深く。 */
    mode: "full" | "deep" | null;
    /** AI の準備中（ダウンロードの確認など）。 */
    isPreparing: boolean;
    /** 全体の解析で使う AI の準備中。 */
    isPreparingFull: boolean;
    /** AI の準備が済んだら読み始める局面と設定。 */
    preparingReading?: Extract<StudyStartRequest, { kind: "deep" }>;
    /** 全体解析の進み具合。 */
    progress: { completed: number; total: number } | null;
    /**
     * 全体の解析（続きから読めないエンジンの深い読みが深さの上限に届いたときも）を最後まで読み終えた回数。
     * 止めた・エンジンが変わった・保存できずに止めた・読めなかった局面があった、などで終わった回は数えない。
     */
    completedRuns: number;
    /** 深く解析している途中経過。 */
    live: StudyLiveSearch | null;
    /** 「解析の設定」のボタンに添える、いまの設定の要点。 */
    settingsSummary: StudyAnalysisSettingsSummary;
    /** いまの設定で全体を解析したときに、実際に解析する局面の数。 */
    fullTargetCount: number | null;
    /**
     * いまの設定で、まだ解析していない局面をすべて解析する。深く解析している途中なら、それを
     * 止めて（そこまでの結果は残る）から始める。
     */
    startFull: (options?: StudyFullStartOptions) => Promise<void>;
    /**
     * 指定した局面を長い時間で解析する。別の局面を深く解析している途中なら、それを止めて
     * （そこまでの結果は残る）切り替える。
     */
    startDeep: (nodeId: string, options?: StudyDeepStartOptions) => Promise<void>;
    /** 止めた「深く解析」を続きから読める局面。無ければ null。 */
    continuableDeepNodeId: string | null;
    /** 止めた「深く解析」を、その続きから読む。 */
    continueDeep: () => Promise<void>;
    cancel: () => Promise<void>;
    form: StudyAnalysisSettingsForm;
}

interface PrepareLayerOptions {
    option?: EngineOption;
    onDeclined?: () => void;
}

interface UseStudyAnalysisOptions {
    onBookWrite?: (write: Promise<void>) => void;
    saveBookReading?: (reading: StudyBookReading, runId: string) => Promise<void>;
    onConvertLayers?: (selectedAi: string | null) => Promise<StudyDocument | null>;
    doc: StudyDocument;
    /** 文書から作った棋譜ツリー（ノード ID は保存用の `nodeId`）。 */
    tree: KifuTree;
    engineOptions: EngineOption[];
    manifestUrl: string;
    engine: StudyEngineIdentity;
    defaultNnuePresetKey?: string;
    onApplyOps: (ops: StudyOp[], options?: StudyApplyOpsOptions) => StudyApplyOpsResult;
    /** 合法手の取得の差し替え。省略時は共通の PositionService。 */
    fetchLegalMoves?: StudyFetchLegalMoves;
    /** 解析の区切り（完了・中止）。送信待ちをすぐ流すのに使う。 */
    onFlush?: () => void;
    setMessage: Dispatch<SetStateAction<Message | null>>;
    /**
     * 編集できない状態（ログインが切れて、結果を保存できない）。この間は、どの入口からも解析を
     * 始めない。進行中・準備中の解析は止める。
     */
    locked?: boolean;
}

// 失敗時はエンジン・AI の準備の内部の言葉を出さず、これを添える（開いたままのページでアプリが更新されるなどで起きる）。

type StudyStartRequest =
    | { kind: "full"; options?: StudyFullStartOptions }
    | { kind: "deep"; nodeId: string; selection: NnueSelection; multiPv: number; threads: number };

type StudyAiSettings = Pick<
    StudyAnalysisSettingsForm,
    "engineId" | "engines" | "nnueSelection" | "nnueList" | "isNnueListLoading" | "presets"
>;

export function isSelectedStudyAi(
    layer: Pick<StudyLayer, "spec" | "display">,
    form: StudyAiSettings,
): boolean {
    if (form.engines.find((item) => item.id === form.engineId)?.kind === "external") {
        return (
            layer.spec.engine.kind === "external" &&
            (layer.spec.version === 1 ? layer.spec.engine.version : layer.spec.engine.id) ===
                form.engineId
        );
    }
    return (
        layer.spec.engine.kind !== "external" &&
        isStudyLayerOfSelectedAi(
            layer,
            form.nnueSelection,
            form.nnueList,
            form.isNnueListLoading,
            form.presets,
        )
    );
}

const layerLimitMessage = () =>
    t("study.analysis.layerLimitError", { count: STUDY_LIMITS.layersPerStudy });

function fullAnalysisSpec(form: StudyAnalysisSettingsForm) {
    const option = form.engines.find((item) => item.id === form.engineId);
    const external = option?.kind === "external";
    const nnue = external
        ? null
        : selectedNnue(form.nnueSelection, form.nnueList, form.isNnueListLoading, form.presets);
    if (nnue === undefined) return null;
    return buildStudyLayerSpec({
        engine: external
            ? { kind: "external", name: option.label, version: option.id }
            : form.builtinEngine,
        appVersion: form.builtinEngine.appVersion,
        nnue,
        limits: {
            timeMs: form.settings.batchAnalysisTimeMs,
            depth: form.settings.batchAnalysisDepth,
        },
        multiPv: 1,
    });
}

export function studyWorkspaceDisplayLayer(
    doc: StudyDocument,
    analysis: StudyAnalysisController,
    comparing: boolean,
): string | null {
    return chooseStudyDisplayLayer(
        doc,
        (layer) => isSelectedStudyAi(layer, analysis.form),
        analysis.live,
        comparing && (fullAnalysisSpec(analysis.form) ? true : "unresolved"),
    );
}

const targetCache = new WeakMap<
    KifuTree,
    { doc: StudyDocument; layerId: string; timeMs: number; targets: ReadonlySet<string> }
>();

function studyAnalysisTargets(
    doc: StudyDocument,
    tree: KifuTree,
    spec: StudyLayer["spec"],
    layerId: string,
    timeMs: number,
) {
    const cached = targetCache.get(tree);
    if (cached?.doc === doc && cached.layerId === layerId && cached.timeMs === timeMs)
        return cached.targets;

    // 「読む」で完了した局面も解析済みなので、表示用に選んだ最深の結果だけでは判定できない。
    const layers = doc.layers.filter(
        (layer) =>
            isSameStudyAi(layer, { spec }) &&
            (layer.spec.version === 2 ||
                isStudyAutoReadLayer(layer) ||
                (layer.spec.limits.timeMs ?? 0) >= timeMs),
    );
    const targets = new Set<string>();
    const pending = [tree.rootId];
    while (pending.length) {
        const id = pending.pop() as string;
        const node = tree.nodes.get(id);
        if (!node) continue;
        if (isStudyPassMove(node.usiMove)) {
            if (spec.engine.kind === "external") continue;
            const moves = studyPathTo(tree, id).flatMap(
                (key) => tree.nodes.get(key)?.usiMove ?? [],
            );
            if (!studyLineFitsPassLimit(tree.startSfen, moves)) continue;
        }
        if (
            !layers.some((layer) => {
                const result = layer.results[id];
                if (result && isStudyResultUnset(result)) return false;
                return layer.spec.version === 1
                    ? result?.completion === "completed"
                    : result?.coverage?.read || (result?.coverage?.fullTimeMs ?? -1) >= timeMs;
            })
        )
            targets.add(id);
        pending.push(...node.children);
    }
    targetCache.set(tree, { doc, layerId, timeMs, targets });
    return targets;
}

function hasNodeOutside(tree: KifuTree, nodes: KifuTree["nodes"]): boolean {
    for (const id of tree.nodes.keys()) if (!nodes.has(id)) return true;
    return false;
}

export function studyFullAnalysisPlan(
    doc: StudyDocument,
    form: StudyAnalysisSettingsForm,
    tree: KifuTree,
) {
    const spec = fullAnalysisSpec(form);
    if (!spec) return { count: null, reason: t("study.analysis.waitingForAiLabel") };
    const layerId = studyLayerId(buildStudyLayerSpecV2(spec));
    const capped =
        new Set(doc.layers.map(studyAiKey)).size >= STUDY_LIMITS.layersPerStudy &&
        !doc.layers.some((layer) => isSameStudyAi(layer, { spec }));
    const root = tree.nodes.get(tree.rootId);
    return {
        count: studyAnalysisTargets(doc, tree, spec, layerId, form.settings.batchAnalysisTimeMs)
            .size,
        reason: capped
            ? layerLimitMessage()
            : root && sidesWithoutKing(root.positionAfter).length
              ? t("study.analysis.noKingError")
              : null,
    };
}

export function countStudyAnalysisTargets(
    doc: StudyDocument,
    form: StudyAnalysisSettingsForm,
    tree: KifuTree,
) {
    return studyFullAnalysisPlan(doc, form, tree).count;
}

export function useStudyAnalysis({
    saveBookReading,
    onBookWrite,
    doc,
    onConvertLayers,
    tree,
    engineOptions,
    manifestUrl,
    engine,
    defaultNnuePresetKey,
    onApplyOps,
    fetchLegalMoves,
    onFlush,
    setMessage: showMessage,
    locked = false,
}: UseStudyAnalysisOptions): {
    controller: StudyAnalysisController;
    /** AI のダウンロード確認ダイアログ（`MatchNnueDownloadDialog`）に渡す状態。 */
    download: ReturnType<typeof useMatchNnueDownload>;
    /** ダウンロードをやめ、簡易 AI に切り替えて、頼まれていた解析を始める。 */
    switchToSimpleAi: () => void;
} {
    const conversion = useRef<Promise<StudyDocument | null> | null>(null);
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
    const nnueContext = useNnueContextOptional();
    const {
        analysisNnueSelection,
        setAnalysisNnueSelection,
        analysisNnueId,
        nnueList,
        isNnueListLoading,
        isPresetsLoading,
        presetConfigs,
        resolveNnue,
        waitForNnueSelection,
    } = useNnueManager({
        defaultNnueSelection: createDefaultNnueSelection(
            defaultNnuePresetKey ?? DEFAULT_PRESET_KEY,
        ),
        manifestUrl,
        // 対局用のエンジンは持たないので、再起動するものは無い。
        restartEngineForNnue: () => Promise.resolve(),
    });
    // 解析は利用者が押さなくても始まる（読み方の「読む」・全体の解析の再開）。始めるときに消すのは解析が出した
    // 知らせだけにし、ほかの操作の知らせは時間で消えるまで残す。
    const shownMessageRef = useRef<Message | null>(null);
    const setMessage = (next: Message | null): void => {
        const shown = shownMessageRef.current;
        shownMessageRef.current = next;
        showMessage((current) => next ?? (current === shown ? null : current));
    };
    const download = useMatchNnueDownload({
        manifestUrl,
        resolveNnue,
        setMessage,
        // 断ったのは利用者なので、知らせは出さない。
        silentOnDecline: true,
    });
    /** 確認の画面で、利用者がダウンロードを断った（確かめられなかった・取りやめになったのと見分ける）。 */
    const declinedRef = useRef(false);

    const [mode, setMode] = useState<"full" | "deep" | null>(null);
    const [preparing, setPreparing] = useState<StudyStartRequest | null>(null);
    const isPreparing = preparing !== null;
    const [live, setLive] = useState<StudyLiveSearch | null>(null);
    /** 続きから読める読みの、結果を保存する設定（続けて読むときも同じ設定に書く）。 */
    const [deepLayer, setDeepLayer] = useState<StudyLayerRef | null>(null);
    const [completedRuns, setCompletedRuns] = useState(0);
    /** いまの解析で、読めなかった局面があったか（あれば、最後まで進んでも読み終えたことにしない）。 */
    const runErrorRef = useRef<string | null>(null);
    /** いまの解析で、評価値が 1 つも届かなかった局面の数。 */
    const unscoredRef = useRef({ count: 0 });
    // 読み終えたあとに保存結果が届く。次の解析の通知には反映しない。
    const fullRunRef = useRef<symbol | null>(null);
    const [lastFull, setLastFull] = useState<{
        id: symbol;
        docId: string;
        /** 最後に見た局面。 */
        nodes: KifuTree["nodes"];
        /** 解析を始めてから局面が足されたか。作り直した局面は ID が同じなので、後から集合を比べても分からない。 */
        hasAddedNodes: boolean;
        saveFailed: boolean;
        outcome?: NonNullable<StudyAnalysisController["fullOutcome"]>;
    } | null>(null);
    if (lastFull?.docId === doc.id && lastFull.nodes !== tree.nodes) {
        const added = hasNodeOutside(tree, lastFull.nodes);
        if (added || tree.nodes.size !== lastFull.nodes.size) {
            setLastFull({
                ...lastFull,
                nodes: tree.nodes,
                hasAddedNodes: lastFull.hasAddedNodes || added,
            });
        }
    }
    const finishFull = (completed: boolean): void => {
        const id = fullRunRef.current;
        if (id === null) return;
        fullRunRef.current = null;
        const error = runErrorRef.current;
        const outcome: NonNullable<StudyAnalysisController["fullOutcome"]> =
            error !== null
                ? { kind: "failed", detail: error }
                : completed
                  ? { kind: "completed", detail: t("study.candidates.fullRunFinishedNotice") }
                  : { kind: "interrupted", detail: t("study.analysisRun.interruptedNotice") };
        // 最後まで読めなかった解析は「全部読んだ」と誤解されないので、途中で足した局面があっても知らせる。
        setLastFull((previous) =>
            previous?.id === id
                ? {
                      ...previous,
                      outcome,
                      hasAddedNodes: outcome.kind === "completed" && previous.hasAddedNodes,
                  }
                : previous,
        );
    };
    /** 続きから読める読みを始めたときのスレッド数（スレッド数を変えたら、続きではなく読み直す）。 */
    const [deepThreads, setDeepThreads] = useState<number | null>(null);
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
        lastDepth: number | null;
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
    const latestRef = useRef({ doc, tree, onApplyOps, onFlush });
    useEffect(() => {
        latestRef.current = { doc, tree, onApplyOps, onFlush };
    }, [doc, tree, onApplyOps, onFlush]);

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
        const id = fullRunRef.current;
        const outcome = latestRef.current.onApplyOps(ops);
        if (outcome instanceof Promise) {
            void outcome.then((saved) => {
                // 保存できなかった理由は呼び出し側が画面に出す。ここでは黙って続けないよう止める。
                if (saved || !mountedRef.current) return;
                if (id !== null)
                    setLastFull((previous) =>
                        previous?.id === id ? { ...previous, saveFailed: true } : previous,
                    );
                if (stopOnFailure()) void cancelRef.current();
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
                {
                    type: "putAnalysis",
                    layerId: layer.layerId,
                    nodeId,
                    result: { ...result, request: layer.runtime.request },
                },
            ],
            { syncDelayMs: READING_SYNC_DELAY_MS },
        );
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
            result: { ...result, request: layer.runtime.request },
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
    const reportedBookErrors = useRef(new Set<string>());
    const record = studyBookRecorder(
        saveBookReading,
        (text) => setMessage({ type: "error", text }),
        onBookWrite,
        reportedBookErrors.current,
    );
    const pool = useEnginePool({
        startBookRun: record,
        createClient: () => {
            const create = engineOption?.batch?.createClient ?? engineOption?.createClient;
            if (!create) throw new Error(t("study.analysis.noEngineError"));
            return trackStudyEngine(create());
        },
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
            if (read && analyzed.runtimeNodeId === read.nodeId) {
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
                // 深さだけの通知でも読み始めを示し、以降は候補手と同時に表示する。
                if (event.depth !== undefined) read.lastDepth = event.depth;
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
        },
        onComplete: () => {
            dropUnboundedRead();
            // 保存を待たずに終えるので、そのあとに始めた解析は、この保存の失敗で止めない。
            const generation = generationRef.current;
            flushResults(() => generationRef.current === generation);
            if (runErrorRef.current === null && unscoredRef.current.count > 0) {
                const text =
                    fullRunRef.current === null
                        ? t("study.analysis.positionFailedError")
                        : t("study.analysis.unscoredPositionsError", {
                              count: unscoredRef.current.count,
                          });
                runErrorRef.current = text;
                setMessage({ text, type: "error" });
            }
            finishFull(true);
            if (runErrorRef.current === null) setCompletedRuns((count) => count + 1);
            setMode(null);
            setLive(null);
            latestRef.current.onFlush?.();
        },
        onPositionUnscored: async (job, bestmove) => {
            // 調べている間に始まった別の解析に数えない。
            const run = unscoredRef.current;
            // 指す手の無い局面と入玉の宣言は、評価値を返さないエンジンがある。投了は合法手があっても返せる。
            if (bestmove === "win") return;
            if (!isStudyUsiMove(bestmove)) {
                const legal = await fetchStudyLegalMoves(
                    job.sfen,
                    job.moves,
                    fetchLegalMoves,
                ).catch((error: unknown) => {
                    console.error("[study] 合法手を調べられませんでした:", error);
                    return null;
                });
                if (legal?.length === 0) return;
            }
            run.count += 1;
        },
        onError: (ply, error) => {
            const text = isEngineCommandError(error, "evaluatorInUse")
                ? t("study.analysis.builtInEngineBusyError")
                : t("study.analysis.somePositionsFailedError");
            runErrorRef.current = text;
            console.error(`[study] 解析に失敗しました (ply=${ply}):`, error);
            setMessage({ text, type: "error" });
        },
    });

    const deepClient =
        engineOption?.createDeepAnalysisClient ??
        (engineOption?.kind !== "external" && engineOption?.maxParallel !== 1
            ? engineOption?.createClient
            : undefined);
    const deep = useStudyDeepSearch({
        startBookRun: record,
        createClient: deepClient ? () => trackStudyEngine(deepClient()) : null,
        clientKey: engineOption?.id,
        completedAfterMs: STUDY_DEEP_TIME_MS,
        onResult: (request, result) => {
            handlePositionAnalyzed({
                layer: request.layer,
                runtimeNodeId: request.nodeId,
                ply: latestRef.current.tree.nodes.get(request.nodeId)?.ply ?? 0,
                result,
            });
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
            setMessage({ text: t("study.analysis.positionFailedError"), type: "error" });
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
        return t("study.analysis.materialAiLabel");
    };
    const aiName = isExternalEngine
        ? (engineOption?.label ?? t("study.analysis.externalEngineLabel"))
        : nameOf(analysisNnueSelection);
    const settingsSummary: StudyAnalysisSettingsSummary = { aiName, threads: cpuThreads };
    // 全体の解析は評価値と悪手の印に使うので、最善手だけ読む（候補手を並べるのは「読む」の役目）。
    const fullMultiPv = 1;
    /** AI を準備し、解析レイヤーを決める。準備できなければ null（理由は画面に出す）。 */
    /** `selection` が null のときは、解析の AI の選択（自動で決まる値）に従う。 */
    const prepareLayer = async (
        selection: NnueSelection | null,
        limits: { timeMs: number; depth: number },
        multiPv: number,
        mode: "full" | "read",
        isCurrent: () => boolean,
        requested?: PrepareLayerOptions,
    ) => {
        const option = requested?.option ?? engineOption;
        let resolved: ResolvedNnue | null = null;
        let meta: NnueMeta | null = null;
        try {
            // 外部エンジンには評価関数を渡さないので、用意もしない。
            if (option?.kind !== "external") {
                // 解析の AI の選択に従うときは、自動の選択が決まるのを待ち、決まった AI で確かめて準備する
                // （AI を指定した開始は待たない）。
                let target = selection;
                if (!target) {
                    const decided = await waitForNnueSelection(["analysis"]);
                    // 待つ間に中止・始め直しがあれば、古い要求ではダウンロードの確認を開かない。
                    if (!isCurrent()) return null;
                    target = decided.analysis;
                }
                declinedRef.current = false;
                if (!(await download.ensureMatchNnue([target]))) {
                    if (declinedRef.current && isCurrent()) requested?.onDeclined?.();
                    return null;
                }
                resolved = await resolveNnue(target);
                if (resolved) {
                    meta = (await nnueContext?.storage.getMeta(resolved.nnueId)) ?? null;
                }
            }
        } catch (error) {
            console.error("[study] AI を準備できませんでした:", error);
            setMessage({
                text: t("study.analysis.prepareAiError"),
                type: "error",
            });
            return null;
        }
        try {
            const layer = buildStudyLayerRefFromNnue({
                mode,
                engine:
                    option?.kind === "external"
                        ? { kind: "external", name: option.label, version: option.id }
                        : engine,
                appVersion: engine.appVersion,
                resolved,
                meta,
                fallbackName: option?.kind === "external" ? option.label : MATERIAL_AI_NAME,
                limits,
                multiPv,
            });
            const fresh =
                onConvertLayers &&
                latestRef.current.doc.layers.some((item) => item.spec.version === 1)
                    ? await convertOnce(onConvertLayers, studyAiKey(layer))
                    : null;
            return { layer, resolved, fresh };
        } catch (error) {
            console.error("[study] 解析の設定を作れませんでした:", error);
            setMessage({ text: t("study.analysis.prepareLayerError"), type: "error" });
            return null;
        }
    };

    /** レイヤーを文書に足せるか（1 つのノートに持てる数の上限）。 */
    const canUseLayer = (layer: StudyLayerRef, { layers }: StudyDocument): boolean => {
        if (
            layers.length < STUDY_LIMITS.layersPerStudy ||
            layers.some((item) => item.id === layer.layerId)
        )
            return true;
        setMessage({
            text: layers.some((item) => item.spec.version === 1)
                ? t("study.analysis.mergeLayersError")
                : layerLimitMessage(),
            type: "error",
        });
        return false;
    };

    const run = (
        jobs: AnalysisJob[],
        prepared: { layer: StudyLayerRef; resolved: ResolvedNnue | null },
        multiPv: number,
        nextMode: "full" | "deep",
        resumed = false,
    ): void => {
        // 画面側の無効化だけに頼らず、ここでも確かめる（結果を保存できない解析は始めない）。
        if (lockedRef.current) return;
        const { layer, resolved } = prepared;
        // 設定（レイヤー）は、ここでは文書に作らない。最初の結果を反映するときに一緒に作る
        // （`handlePositionAnalyzed`）。始めてすぐ中止したときに、結果が 1 件も無い設定が
        // 一覧に残らないようにするため。結果を保存できなかったら `flushResults` が解析を止める。
        if (nextMode === "full") {
            dropUnboundedRead();
        }
        setMode(nextMode);
        // 全体解析は一括、深い解析（続きから読めないときの、止めるまで読み続ける読み）は 1 局面として数える
        if (!resumed) track("analysis_start", { kind: nextMode === "full" ? "batch" : "single" });
        runErrorRef.current = null;
        unscoredRef.current = { count: 0 };
        const id = nextMode === "full" ? Symbol() : null;
        fullRunRef.current = id;
        if (id !== null) {
            const { doc: current, tree: currentTree } = latestRef.current;
            setLastFull({
                id,
                docId: current.id,
                nodes: currentTree.nodes,
                hasAddedNodes: false,
                saveFailed: false,
            });
        }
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
            text: t("study.analysis.noKingError"),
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
    ): Promise<void> => {
        if (!afterCancel && (pool.isRunning || isDeepSearching)) return;
        if (preparingRef.current || !mountedRef.current) return;
        if (lockedRef.current) return;
        if (rejectWithoutKing()) return;
        const generation = generationRef.current + 1;
        generationRef.current = generation;
        preparingRef.current = true;
        requestRef.current = request;
        setPreparing(request);
        try {
            setMessage(null);
            await task(() => mountedRef.current && generationRef.current === generation);
        } finally {
            if (generationRef.current === generation) {
                preparingRef.current = false;
                requestRef.current = null;
                if (mountedRef.current) setPreparing(null);
            }
        }
    };

    const runRef = useRef(run);
    useLayoutEffect(() => {
        runRef.current = run;
    });

    /** `selection` が null のときは、解析の AI の選択に従う（設定の画面で AI を選び直していない）。 */
    const startFullWith = (
        selection: NnueSelection | null,
        afterCancel = false,
        options?: StudyFullStartOptions,
    ): Promise<void> =>
        withPreparation(
            { kind: "full", options },
            async (isCurrent) => {
                const draft = options?.draft;
                const batchSettings = draft?.settings ?? settings;
                const option = draft
                    ? engineOptions.find((item) => item.id === draft.engineId)
                    : engineOption;
                if (!option) return;
                const limits = {
                    timeMs: batchSettings.batchAnalysisTimeMs,
                    depth: batchSettings.batchAnalysisDepth,
                };
                const prepared = await prepareLayer(
                    selection,
                    limits,
                    fullMultiPv,
                    "full",
                    isCurrent,
                    { option },
                );
                if (!isCurrent() || lockedRef.current) return;
                // 準備（AI の読み込み）を待つ間に、「読む」を入れ直すなどの操作があれば始めない。
                if (options?.isWanted && !options.isWanted()) return;
                if (!prepared) return;
                if (!canUseLayer(prepared.layer, prepared.fresh ?? latestRef.current.doc)) return;
                const current = latestRef.current;
                const targets = studyAnalysisTargets(
                    current.doc,
                    current.tree,
                    prepared.layer.spec,
                    prepared.layer.layerId,
                    limits.timeMs,
                );
                const jobs: AnalysisJob[] = collectTreeAnalysisJobs(current.tree, {
                    includeRoot: true,
                    isAnalyzed: (node) => !targets.has(node.id),
                }).map((job) => ({
                    ply: job.ply,
                    sfen: current.tree.startSfen,
                    moves: job.moves,
                    timeMs: limits.timeMs,
                    depth: limits.depth,
                    nodeId: job.nodeId,
                    sideToMove: job.sideToMove,
                }));
                if (jobs.length === 0) return;
                // 止めてある「深く解析」の読みは手放す（全体の解析と同時にエンジンを持ち続けない）。
                await deep.release();
                if (!isCurrent() || lockedRef.current) return;
                if (options?.isWanted && !options.isWanted()) return;
                if (draft) {
                    // プールは描画時のエンジンとスレッド数を使うため、開始前に確定した設定を反映する。
                    flushSync(() => {
                        setSettings((latest) => ({
                            ...normalizeAnalysisSettings(latest),
                            batchAnalysisTimeMs: draft.settings.batchAnalysisTimeMs,
                            studyThreads: draft.settings.studyThreads,
                        }));
                        // 選び直した AI だけを保存する（そのまま始めたなら、自動の選択の印を残す）。
                        if (selection) form.onNnueSelectionChange(selection);
                        if (option.id !== startedEngineIdRef.current)
                            form.onEngineIdChange(option.id, true);
                    });
                }
                runRef.current(jobs, prepared, fullMultiPv, "full", options?.resumed);
            },
            afterCancel,
        );

    /**
     * 深く解析している途中なら、止め終わってから `start` を呼ぶ。止め終わるまでに別の中止・開始
     * （エンジンの切り替えも）があれば世代が変わるので、止める前に押された開始は取りやめる。
     */
    const afterStoppingDeep = async (
        start: (afterCancel: boolean) => Promise<void>,
        options?: StudyFullStartOptions,
    ): Promise<void> => {
        // 始められないと分かっている局面では、読みを止めない。
        if (rejectWithoutKing()) return;
        const deepActive =
            activeMode === "deep" || (preparingRef.current && requestRef.current?.kind === "deep");
        const stopped = stoppingRef.current ?? (deepActive ? cancel() : null);
        if (!stopped) return start(false);
        const generation = generationRef.current;
        await stopped;
        if (!mountedRef.current || generationRef.current !== generation) return;
        if (options?.isWanted && !options.isWanted()) return;
        await start(true);
    };

    const deepMultiPv = Math.min(STUDY_LIMITS.multiPv, Math.max(1, settings.deepMultiPv));
    /** `selection` が null のときは、解析の AI の選択に従う。 */
    const startDeepWith = (
        nodeId: string,
        selection: NnueSelection | null,
        afterCancel = false,
        options?: StudyDeepStartOptions,
    ): Promise<void> =>
        withPreparation(
            {
                kind: "deep",
                nodeId,
                selection: selection ?? analysisNnueSelection,
                multiPv: deepMultiPv,
                threads: cpuThreads,
            },
            async (isCurrent) => {
                const limits = { timeMs: STUDY_DEEP_TIME_MS, depth: STUDY_DEEP_DEPTH };
                const prepared = await prepareLayer(
                    selection,
                    limits,
                    deepMultiPv,
                    "read",
                    isCurrent,
                    { onDeclined: options?.onDeclined },
                );
                if (!isCurrent() || !prepared || lockedRef.current) return;
                if (!canUseLayer(prepared.layer, prepared.fresh ?? latestRef.current.doc)) return;
                const current = latestRef.current;
                const node = current.tree.nodes.get(nodeId);
                if (!node) return;
                const moves: string[] = [];
                for (const id of studyPathTo(current.tree, nodeId)) {
                    const move = current.tree.nodes.get(id)?.usiMove;
                    if (move) moves.push(move);
                }
                if (deepClient && studyLineFitsPassLimit(current.tree.startSfen, moves)) {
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
                            multiPv: deepMultiPv,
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
                    lastDepth: null,
                    tracker: createStudyReadingTracker(),
                    // 最初の値は待たずに写す（読み始めの欄が空のままにならないように）。
                    throttle: createStudyLiveThrottle(() => {
                        if (unboundedReadRef.current !== read) return;
                        const preview = read.collector.finish("aborted");
                        const status = read.tracker.status(0);
                        const depth = read.lastDepth;
                        setLive((previous) =>
                            !previous || previous.nodeId !== read.nodeId
                                ? previous
                                : {
                                      ...previous,
                                      depth,
                                      hasInfo: true,
                                      preview: preview ?? previous.preview,
                                      status,
                                  },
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
                    threads: cpuThreads,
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
                    deepMultiPv,
                    "deep",
                );
            },
            afterCancel,
        );

    const startDeep = async (nodeId: string, options?: StudyDeepStartOptions): Promise<void> => {
        if (activeMode !== "deep" && requestRef.current?.kind !== "deep" && !stoppingRef.current) {
            return startDeepWith(nodeId, null, false, options);
        }
        // 深く解析している読みは 1 つだけにする。止めた読みの結果は「途中まで」として残る。
        // `cancel` は世代を同期で進めるので、止め終わるまでに別の中止・開始があれば世代が変わる。
        const stopped = cancel();
        const generation = generationRef.current;
        await stopped;
        if (!mountedRef.current || generationRef.current !== generation) return;
        await startDeepWith(nodeId, null, true, options);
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
        if (mountedRef.current) setPreparing(null);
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
            finishFull(false);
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
    const engineOptionId = engineOption?.id;
    const fullStartEngineRef = useRef<string | null>(null);
    const startedEngineIdRef = useRef(engineOptionId);
    const notifyEngineChanged = useEffectEvent(() =>
        setMessage({ text: t("study.analysis.engineChangedNotice"), type: "error" }),
    );
    useLayoutEffect(() => {
        if (startedEngineIdRef.current === engineOptionId) return;
        startedEngineIdRef.current = engineOptionId;
        const forFullStart = fullStartEngineRef.current === engineOptionId;
        fullStartEngineRef.current = null;
        if (forFullStart) return;
        // 読みを止め終わるのを待って始めようとしている解析は、切り替える前のエンジンの条件で
        // 始めることになるので取りやめる。
        if (stoppingRef.current) generationRef.current += 1;
        if (preparingRef.current || pool.isRunning || isDeepSearching) {
            void cancelRef.current();
            notifyEngineChanged();
        }
    }, [engineOptionId, pool.isRunning, isDeepSearching]);

    /** 簡易 AI でのやり直し。頼んだ側は、やり直しが済むまでを 1 回の開始として待つ。 */
    const simpleAiRestartRef = useRef<Promise<void> | null>(null);
    const switchToSimpleAi = (): void => {
        const request = requestRef.current;
        // 確認ダイアログを閉じる（待っていた準備は「ダウンロードしない」で終わる）。
        generationRef.current += 1;
        preparingRef.current = false;
        requestRef.current = null;
        download.cancel();
        if (request?.kind !== "full" || !request.options?.draft)
            setAnalysisNnueSelection(MATERIAL_SELECTION);
        setPreparing(null);
        if (!request || lockedRef.current) return;
        // 選択の保存を待たず、簡易 AI を指定して同じ依頼をやり直す。閉じたダイアログの後始末
        // （AI の確認の終了）が済んでから始めるよう、次のタスクに回す。
        const restart = new Promise<void>((resolve) => {
            setTimeout(() => {
                if (!mountedRef.current) return resolve();
                void (
                    request.kind === "full"
                        ? startFullWith(MATERIAL_SELECTION, false, request.options)
                        : startDeepWith(request.nodeId, MATERIAL_SELECTION)
                ).finally(resolve);
            }, 0);
        }).finally(() => {
            if (simpleAiRestartRef.current === restart) simpleAiRestartRef.current = null;
        });
        simpleAiRestartRef.current = restart;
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

    const form: StudyAnalysisSettingsForm = {
        builtinEngine: engine,
        settings,
        onSettingsChange: setSettings,
        nnueSelection: analysisNnueSelection,
        onNnueSelectionChange: setAnalysisNnueSelection,
        presets: presetConfigs,
        nnueList,
        isNnueListLoading,
        isPresetsLoading,
        engines: engineOptions.map((option) => ({
            id: option.id,
            label: option.label,
            maxThreads: option.maxThreads,
            kind: option.kind === "external" ? ("external" as const) : ("internal" as const),
        })),
        engineId: engineOption?.id ?? "",
        maxThreads: engineOption?.maxThreads ?? null,
        onEngineIdChange: (id, forFullStart) => {
            fullStartEngineRef.current = forFullStart ? id : null;
            setAnalysisEngineId(id);
        },
    };
    function convertOnce(convert: NonNullable<typeof onConvertLayers>, ai: string | null) {
        conversion.current ??= convert(ai)
            .catch(() => null)
            .finally(() => {
                conversion.current = null;
            });
        return conversion.current;
    }
    const startConversion = useEffectEvent(() => {
        if (
            !onConvertLayers ||
            conversion.current ||
            !doc.layers.some((layer) => layer.spec.version === 1)
        )
            return;
        const selected = doc.layers.find((layer) => isSelectedStudyAi(layer, form));
        void convertOnce(onConvertLayers, selected ? studyAiKey(selected) : null);
    });
    const hasLegacy = doc.layers.some((layer) => layer.spec.version === 1);
    useEffect(() => {
        if (!locked && hasLegacy && !isNnueListLoading) startConversion();
    }, [locked, hasLegacy, isNnueListLoading]);
    // 止めた読みのエンジンは、読み始めたときのスレッド数のまま。スレッド数を変えたら続きを読まない。
    const canContinueDeep =
        deep.state.phase === "paused" &&
        deep.state.canContinue &&
        deepThreads === cpuThreads &&
        deepLayer !== null &&
        deepLayer.runtime.multiPv === deepMultiPv &&
        isSelectedStudyAi(deepLayer, form);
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
                  threads: deepThreads,
              }
            : null;
    const fullTargetCount = countStudyAnalysisTargets(doc, form, tree);
    return {
        controller: {
            mode: activeMode,
            fullOutcome:
                lastFull?.outcome && lastFull.docId === doc.id && !lastFull.hasAddedNodes
                    ? { ...lastFull.outcome, saveFailed: lastFull.saveFailed }
                    : undefined,
            isPreparing,
            isPreparingFull: preparing?.kind === "full",
            preparingReading: preparing?.kind === "deep" ? preparing : undefined,
            progress:
                activeMode === "full" && pool.progress
                    ? { completed: pool.progress.completed, total: pool.progress.total }
                    : null,
            completedRuns,
            live: activeMode === "deep" ? (deepLive ?? live) : null,
            settingsSummary,
            fullTargetCount,
            startFull: async (options) => {
                await afterStoppingDeep(
                    (afterCancel) =>
                        startFullWith(
                            options?.draft?.nnueChosen ? options.draft.nnueSelection : null,
                            afterCancel,
                            options,
                        ),
                    options,
                );
                await simpleAiRestartRef.current;
            },
            startDeep,
            continuableDeepNodeId: canContinueDeep ? deep.state.nodeId : null,
            continueDeep,
            cancel,
            form,
        },
        download: {
            ...download,
            cancel: () => {
                declinedRef.current = true;
                download.cancel();
            },
        },
        switchToSimpleAi,
    };
}
