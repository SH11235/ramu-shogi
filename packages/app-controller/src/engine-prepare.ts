import type { EngineClient, EngineInitOptions, LayerStacksOptions } from "@shogi/engine-client";

/** 評価関数を読み込まない内蔵エンジンに当てる、駒得の評価の段階。 */
export const MATERIAL_FALLBACK_LEVEL = 9;

/** エンジンに読み込む評価関数。 */
export interface EngineNnueLoad {
    nnueId: string;
    layerStacks?: LayerStacksOptions;
    /** 省略するとエンジンの既定のまま。 */
    fvScale?: number;
}

/** 評価関数か、評価関数を決める関数（エンジンが評価関数を読み込めるときだけ呼ぶ）。 */
export type EngineNnueSource =
    | EngineNnueLoad
    | null
    | undefined
    | (() => EngineNnueLoad | null | Promise<EngineNnueLoad | null>);

export interface PrepareEngineOptions {
    init?: EngineInitOptions;
    nnue?: EngineNnueSource;
    /**
     * 評価関数を読み込まなかったときに、駒得の評価を明示的に有効にする。内蔵エンジンは評価関数も
     * 駒得の評価も無いと探索できず、Desktop の一括・深読み用のクライアントは自分では有効にしない。
     * 外部の USI エンジンは知らないオプションなので、呼び出し側が false にする。
     */
    materialFallback?: boolean;
    multiPv?: number;
    /** 置換表の大きさ（MB）。省略するとエンジンの既定のまま。 */
    hashMb?: number;
    /** false を返したら、その段で準備をやめる（後から始まった準備に任せる）。 */
    isCurrent?: () => boolean;
}

const always = () => true;

/**
 * 評価関数を読み込み、FV_SCALE を当てる。`superseded` は途中で `isCurrent` が false になったこと、
 * `skipped` はエンジンが評価関数を読み込めないか、読み込む評価関数が無かったことを表す。
 */
export async function loadEngineNnue(
    client: EngineClient,
    source: EngineNnueSource,
    isCurrent: () => boolean = always,
): Promise<"loaded" | "skipped" | "superseded"> {
    if (!source || !client.loadNnue) return "skipped";
    let nnue: EngineNnueLoad | null;
    if (typeof source === "function") {
        // 選んでいないときは同期で null が返るので、非同期の段を挟まずに抜ける
        const pending = source();
        if (!pending) return "skipped";
        nnue = await pending;
    } else {
        nnue = source;
    }
    if (!isCurrent()) return "superseded";
    if (!nnue) return "skipped";
    await client.loadNnue(nnue.nnueId, nnue.layerStacks);
    if (!isCurrent()) return "superseded";
    if (nnue.fvScale !== undefined) {
        await client.setOption("FV_SCALE", nnue.fvScale);
        if (!isCurrent()) return "superseded";
    }
    return "loaded";
}

/** 候補手の数を当てる。MultiPV を受け付けないエンジンは、既定（1）のまま読ませる。 */
export async function setEngineMultiPv(client: EngineClient, multiPv: number): Promise<void> {
    try {
        await client.setOption("MultiPV", String(multiPv));
    } catch {
        // 候補が 1 つになるだけで、読み自体はできる
    }
}

/**
 * エンジンを起動して、評価関数・候補手の数・置換表の大きさを当てる。途中で `isCurrent` が
 * false になったら false を返す（そこまでに当てた設定は残る）。
 */
export async function prepareEngine(
    client: EngineClient,
    options: PrepareEngineOptions,
): Promise<boolean> {
    const isCurrent = options.isCurrent ?? always;
    await client.init(options.init);
    if (!isCurrent()) return false;

    const nnue = await loadEngineNnue(client, options.nnue, isCurrent);
    if (nnue === "superseded" || !isCurrent()) return false;
    if (nnue === "skipped" && options.materialFallback) {
        await client.setOption("MaterialLevel", MATERIAL_FALLBACK_LEVEL);
        if (!isCurrent()) return false;
    }

    if (options.multiPv !== undefined) {
        await setEngineMultiPv(client, options.multiPv);
        if (!isCurrent()) return false;
    }
    if (options.hashMb !== undefined) {
        await client.setOption("USI_Hash", options.hashMb);
    }
    return isCurrent();
}
