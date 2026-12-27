/**
 * useNnueManager
 *
 * NNUE管理を統合するフック
 * - 対局用NNUE選択（先手・後手）
 * - 分析用NNUE選択
 * - NNUEファイル一覧・プリセット管理
 * - マイグレーション・バリデーション
 */

import type { NnueMeta, NnueSelection, Player, PresetConfig, ResolvedNnue } from "@shogi/app-core";
import { useEffect, useRef, useState } from "react";
import { useLazyNnueLoader } from "../../../hooks/useLazyNnueLoader";
import { useNnueStorage } from "../../../hooks/useNnueStorage";
import { usePresetManager } from "../../../hooks/usePresetManager";
import { isSameNnueSelection, preferLocalNnueSelection } from "../utils/nnueSelectionUtils";
import { useLocalStorage } from "./useLocalStorage";
import { useNnueMigration } from "./useNnueMigration";
import {
    correctNnueSelection,
    type NnueSelectionCheckContext,
    useNnueValidation,
} from "./useNnueValidation";

interface UseNnueManagerParams {
    /** デフォルトのNNUE選択 */
    defaultNnueSelection: NnueSelection;
    /** プリセットmanifest URL */
    manifestUrl?: string;
    /** エンジン再起動コールバック */
    restartEngineForNnue: (side: Player, selection?: NnueSelection) => Promise<void>;
}

/** 対局（先手・後手）と解析に使う AI の保存先 */
const NNUE_SELECTION_KEYS = {
    sente: "shogi:senteNnueSelection",
    gote: "shogi:goteNnueSelection",
    analysis: "shogi:analysisNnueSelection",
} as const;

/**
 * 保存する選択。`auto` は利用者が選んだのではなく自動で決めた値の印で、端末にある AI へ
 * 自動で替えてよいのはこの印のある値だけ（印の無い値は、旧版で保存した値も含めて利用者の選択として保つ）。
 * 選択と印を 1 つの値に入れるのは、片方だけ保存に失敗して食い違わないようにするため。
 */
type StoredNnueSelection = NnueSelection & { auto?: true };

const userChoice = ({ presetKey, nnueId }: NnueSelection): StoredNnueSelection => ({
    presetKey,
    nnueId,
});

/** 自動の修正では、自動で決めた値という印を引き継ぐ。 */
const keepOrigin =
    (next: NnueSelection) =>
    (previous: StoredNnueSelection): StoredNnueSelection =>
        previous.auto ? { ...userChoice(next), auto: true } : userChoice(next);

/** 自動の選択が決まった後の、対局・解析の AI */
export interface DecidedNnueSelections {
    sente: NnueSelection;
    gote: NnueSelection;
    analysis: StoredNnueSelection;
}

const getStorageFlag = (key: string): boolean => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(key) !== null;
};

interface UseNnueManagerResult {
    // 対局用NNUE選択
    senteNnueSelection: NnueSelection;
    setSenteNnueSelection: (selection: NnueSelection) => void;
    handleSenteNnueSelectionChange: (selection: NnueSelection) => void;
    goteNnueSelection: NnueSelection;
    setGoteNnueSelection: (selection: NnueSelection) => void;
    handleGoteNnueSelectionChange: (selection: NnueSelection) => void;

    // 分析用NNUE選択
    analysisNnueSelection: StoredNnueSelection;
    setAnalysisNnueSelection: (selection: NnueSelection) => void;
    analysisNnueId: string | null;

    // NNUEファイル一覧
    nnueList: NnueMeta[];
    isNnueListLoading: boolean;
    refreshNnueList: () => Promise<void>;

    // プリセット
    presets: ReturnType<typeof usePresetManager>["presets"];
    isPresetsLoading: boolean;
    presetConfigs: PresetConfig[];

    // ユーティリティ
    resolveNnue: (selection: NnueSelection) => Promise<ResolvedNnue | null>;
    getPresetDisplayName: (presetKey: string) => string | undefined;
    /**
     * 自動の選択（端末にある AI を既定にする）が決まるのを待ち、決まった選択を返す。
     * 対局・解析を始めるときは、この値で確認からエンジンの準備まで進める。`targets` のどれも
     * 自動で決める値でなければ、待たずにいまの選択を返す。
     */
    waitForNnueSelection: (
        targets?: readonly (keyof DecidedNnueSelections)[],
    ) => Promise<DecidedNnueSelections>;
}

/**
 * NNUE管理を統合するフック
 */
export function useNnueManager({
    defaultNnueSelection,
    manifestUrl,
    restartEngineForNnue,
}: UseNnueManagerParams): UseNnueManagerResult {
    const hasStoredSenteSelectionRef = useRef(getStorageFlag(NNUE_SELECTION_KEYS.sente));
    const hasStoredGoteSelectionRef = useRef(getStorageFlag(NNUE_SELECTION_KEYS.gote));
    const hasStoredAnalysisSelectionRef = useRef(getStorageFlag(NNUE_SELECTION_KEYS.analysis));
    const autoDefault: StoredNnueSelection = { ...userChoice(defaultNnueSelection), auto: true };
    // 対局用 NNUE 選択
    const [senteNnueSelection, storeSenteNnueSelection] = useLocalStorage<StoredNnueSelection>(
        NNUE_SELECTION_KEYS.sente,
        autoDefault,
    );
    const [goteNnueSelection, storeGoteNnueSelection] = useLocalStorage<StoredNnueSelection>(
        NNUE_SELECTION_KEYS.gote,
        autoDefault,
    );

    // 分析用 NNUE 選択
    const [analysisNnueSelection, storeAnalysisNnueSelection] =
        useLocalStorage<StoredNnueSelection>(NNUE_SELECTION_KEYS.analysis, autoDefault);
    const setSenteNnueSelection = (selection: NnueSelection): void =>
        storeSenteNnueSelection(keepOrigin(selection));
    const setGoteNnueSelection = (selection: NnueSelection): void =>
        storeGoteNnueSelection(keepOrigin(selection));
    const fixAnalysisNnueSelection = (selection: NnueSelection): void =>
        storeAnalysisNnueSelection(keepOrigin(selection));
    // 利用者が選んだ時点で「保存済みの選択がある」とみなす。マウント時に読んだ値のままだと、
    // 初めての訪問で「簡易AI（駒得）」を選んでも、保存なしの駒得として既定の AI へ戻されてしまう。
    const setAnalysisNnueSelection = (selection: NnueSelection): void => {
        hasStoredAnalysisSelectionRef.current = true;
        storeAnalysisNnueSelection(userChoice(selection));
    };

    // NNUE再起動用のref（マイグレーション・バリデーションで使用）
    const restartEngineForNnueRef = useRef<
        ((side: Player, selection?: NnueSelection) => Promise<void>) | null
    >(null);
    restartEngineForNnueRef.current = restartEngineForNnue;

    // NNUE ストレージから一覧を取得
    const {
        nnueList,
        isLoading: isNnueListLoading,
        refreshList: refreshNnueList,
    } = useNnueStorage();

    // プリセット一覧を取得
    const {
        presets,
        isLoading: isPresetsLoading,
        hasFetchedPresets,
        hasLoadedPresets,
        isConfigured: isPresetConfigured,
    } = usePresetManager({
        manifestUrl,
        autoFetch: true,
        onDownloadComplete: () => {
            // ダウンロード完了時にストレージを更新
            void refreshNnueList();
        },
    });

    // presetKey から displayName を取得する関数
    const getPresetDisplayName = (presetKey: string): string | undefined => {
        const preset = presets.find(
            (p: { config: PresetConfig }) => p.config.presetKey === presetKey,
        );
        return preset?.config.displayName;
    };

    // NNUE 解決フック（未ダウンロードのプリセットはエラーをスロー）
    const { resolveNnue } = useLazyNnueLoader({ getPresetDisplayName });

    // 端末にある配布 AI から選ぶときの順。配布一覧があればその順、まだ・取れなければ端末にある順。
    const presetKeys = hasLoadedPresets
        ? presets.map((preset) => preset.config.presetKey)
        : [
              ...new Set(
                  nnueList.flatMap((meta) =>
                      meta.source === "preset" && meta.presetKey ? [meta.presetKey] : [],
                  ),
              ),
          ];
    // 消した AI の代わりにも、端末にある AI を優先する。
    const localDefaultSelection = preferLocalNnueSelection(defaultNnueSelection, {
        nnueList,
        presetKeys,
    });

    const usesPresets = Boolean(manifestUrl) && isPresetConfigured;
    // 自動の選択は端末の一覧がそろった時点で決める（使える AI があれば、配布一覧の通信を待たずに
    // 始められる）。配布一覧は候補の順と、端末に無いときのダウンロードの案内にだけ使う。選択の補正は、
    // 取得に成功した配布一覧でだけ行う。
    const isSelectionReady = !isNnueListLoading;
    const checkContext: NnueSelectionCheckContext = {
        nnueList,
        isNnueListLoading,
        presets,
        isPresetsLoading,
        hasLoadedPresets,
        defaultNnueSelection: localDefaultSelection,
        manifestUrl,
    };
    // 自動の選択は、一覧がそろったときに 1 度だけ決める（対局の確認中などに AI が入れ替わらないように）。
    const [decided, setDecided] = useState<DecidedNnueSelections | null>(null);
    const settledRef = useRef(false);
    const waitersRef = useRef<Array<(selections: DecidedNnueSelections) => void>>([]);
    const current: DecidedNnueSelections = {
        sente: senteNnueSelection,
        gote: goteNnueSelection,
        analysis: analysisNnueSelection,
    };
    // 決める描画では、選択の補正も同じ処理で行う（別々に保存すると後から保存した方が勝ち、
    // 決めた AI と保存される AI が食い違う）。
    const isDeciding = isSelectionReady && decided === null;

    useEffect(() => {
        if (!isDeciding) return;
        const decide = (
            value: StoredNnueSelection,
            hasStored: boolean,
            store: (next: (previous: StoredNnueSelection) => StoredNnueSelection) => void,
        ): NnueSelection => {
            const corrected =
                correctNnueSelection(value, hasStored, checkContext)?.selection ?? value;
            // 自動で決めた値（auto の印がある値）だけ、端末に無い配布 AI より端末にある AI に替える。
            const next =
                usesPresets && value.auto
                    ? preferLocalNnueSelection(corrected, { nnueList, presetKeys })
                    : corrected;
            if (isSameNnueSelection(next, value)) return value;
            store(keepOrigin(next));
            return next;
        };
        const analysis = decide(
            analysisNnueSelection,
            hasStoredAnalysisSelectionRef.current,
            storeAnalysisNnueSelection,
        );
        const sente = decide(
            senteNnueSelection,
            hasStoredSenteSelectionRef.current,
            storeSenteNnueSelection,
        );
        if (sente !== senteNnueSelection) void restartEngineForNnueRef.current?.("sente", sente);
        const gote = decide(
            goteNnueSelection,
            hasStoredGoteSelectionRef.current,
            storeGoteNnueSelection,
        );
        if (gote !== goteNnueSelection) void restartEngineForNnueRef.current?.("gote", gote);
        setDecided({ sente, gote, analysis });
    });

    // 決めた選択は、決めた直後の描画で画面に（エンジンにも）反映されている。待っている開始の処理には、
    // その描画の選択を渡す（決めた値と比べて待つと、ほかの保存と重なったときに待ちが解けない）。
    useEffect(() => {
        if (settledRef.current || decided === null) return;
        settledRef.current = true;
        for (const resolve of waitersRef.current.splice(0)) resolve(current);
    });

    const latestRef = useRef(current);
    latestRef.current = current;
    const autoTargetsRef = useRef<Record<keyof DecidedNnueSelections, boolean>>({
        sente: false,
        gote: false,
        analysis: false,
    });
    autoTargetsRef.current = {
        sente: senteNnueSelection.auto === true,
        gote: goteNnueSelection.auto === true,
        analysis: analysisNnueSelection.auto === true,
    };
    const waitForNnueSelection = (
        targets: readonly (keyof DecidedNnueSelections)[] = ["sente", "gote", "analysis"],
    ): Promise<DecidedNnueSelections> => {
        // 自動で決める値を使わない開始は、一覧の取得を待たない。
        const waits = targets.some((target) => autoTargetsRef.current[target]);
        return settledRef.current || !waits
            ? Promise.resolve(latestRef.current)
            : new Promise((resolve) => waitersRef.current.push(resolve));
    };

    // 旧キーからのNNUE選択マイグレーション
    // 旧キーの値は旧版で利用者が選んだものなので、自動で替えない値として移す
    // （解析の hasStored の印は付けない。従来どおり、移行は「この画面で選んだ」とは数えない）。
    useNnueMigration({
        setSenteNnueSelection: (selection) => storeSenteNnueSelection(userChoice(selection)),
        setGoteNnueSelection: (selection) => storeGoteNnueSelection(userChoice(selection)),
        setAnalysisNnueSelection: (selection) => storeAnalysisNnueSelection(userChoice(selection)),
        restartEngineForNnue: (side, selection) =>
            void restartEngineForNnueRef.current?.(side, selection),
    });

    // NNUE 選択のバリデーションと自動修正
    useNnueValidation({
        ...checkContext,
        enabled: !isDeciding,
        senteNnueSelection,
        setSenteNnueSelection,
        goteNnueSelection,
        setGoteNnueSelection,
        analysisNnueSelection,
        setAnalysisNnueSelection: fixAnalysisNnueSelection,
        hasStoredSenteSelection: hasStoredSenteSelectionRef.current,
        hasStoredGoteSelection: hasStoredGoteSelectionRef.current,
        hasStoredAnalysisSelection: hasStoredAnalysisSelectionRef.current,
        restartEngineForNnue: (side, selection) =>
            void restartEngineForNnueRef.current?.(side, selection),
    });

    // 分析用 NNUE ID の導出
    // preset 選択時は nnueList からダウンロード済みの NNUE を探す
    const analysisNnueId = (() => {
        if (analysisNnueSelection.nnueId) {
            return analysisNnueSelection.nnueId;
        }
        if (analysisNnueSelection.presetKey) {
            const presetNnue = nnueList.find(
                (n: NnueMeta) =>
                    n.source === "preset" && n.presetKey === analysisNnueSelection.presetKey,
            );
            return presetNnue?.id ?? null;
        }
        return null;
    })();

    // プリセット設定のみを抽出（UIコンポーネント用）
    const presetConfigs = presets.map((p: { config: PresetConfig }) => p.config);

    // NNUE選択変更時にエンジンを再起動するラッパー（先手）
    const handleSenteNnueSelectionChange = (newSelection: NnueSelection) => {
        // 利用者が選んだ時点で「保存済みの選択がある」とみなす（解析用と同じ。初めての訪問で
        // 「簡易AI（駒得）」を選んでも、既定の AI へ戻されないようにする）。
        hasStoredSenteSelectionRef.current = true;
        storeSenteNnueSelection(userChoice(newSelection));
        // 新しいselectionを明示的に渡す（state更新前に参照されるのを防ぐ）
        void restartEngineForNnue("sente", newSelection);
    };

    // NNUE選択変更時にエンジンを再起動するラッパー（後手）
    const handleGoteNnueSelectionChange = (newSelection: NnueSelection) => {
        hasStoredGoteSelectionRef.current = true;
        storeGoteNnueSelection(userChoice(newSelection));
        // 新しいselectionを明示的に渡す（state更新前に参照されるのを防ぐ）
        void restartEngineForNnue("gote", newSelection);
    };

    return {
        // 対局用NNUE
        senteNnueSelection,
        setSenteNnueSelection,
        handleSenteNnueSelectionChange,
        goteNnueSelection,
        setGoteNnueSelection,
        handleGoteNnueSelectionChange,
        // 分析用NNUE
        analysisNnueSelection,
        setAnalysisNnueSelection,
        analysisNnueId,
        // NNUE一覧
        nnueList,
        isNnueListLoading,
        refreshNnueList,
        // プリセット
        presets,
        // 初回の取得を始める effect の前にも、取得失敗と表示しない。
        isPresetsLoading: isPresetsLoading || (usesPresets && !hasFetchedPresets),
        presetConfigs,
        // ユーティリティ
        resolveNnue,
        getPresetDisplayName,
        waitForNnueSelection,
    };
}
