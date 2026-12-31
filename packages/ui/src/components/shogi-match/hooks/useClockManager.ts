import type { Player } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useEffect, useRef, useState } from "react";

// クロック更新インターバル（ms）
const CLOCK_UPDATE_INTERVAL_MS = 200;

/**
 * 各プレイヤーの時間設定
 */
export type ClockSettings = Record<
    Player,
    {
        mainMs: number;
        byoyomiMs: number;
        /** 1 手指すごとに持ち時間へ足す時間（フィッシャー）。0 なら足さない */
        incrementMs: number;
        enabled: boolean;
    }
>;

/**
 * 時計の状態
 */
interface ClockState {
    mainMs: number;
    byoyomiMs: number;
    /** 設定の加算（エンジンに渡すために時計の状態にも持つ。対局中は変わらない） */
    incrementMs: number;
}

/** 手番を移すときの加算の扱い */
export interface ClockTurnOptions {
    /** 指し終えて手番が移った。指した側の持ち時間に加算を足す */
    moved?: boolean;
    /** 「待った」で取り消した、それぞれの側の手の数。その手で得た加算を持ち時間から引く */
    undone?: Partial<Record<Player, number>>;
}

/**
 * 全体の時計状態（両プレイヤー + 現在刻んでいる側）
 */
export interface TickState {
    sente: ClockState;
    gote: ClockState;
    ticking: Player | null;
    lastUpdatedAt: number;
}

/**
 * useClockManager の props
 */
interface UseClockManagerProps {
    /** 時間設定 */
    timeSettings: ClockSettings;
    /** 対局が実行中かどうか */
    isMatchRunning: boolean;
    /** 時間を使い切っても時間切れにしない側か。その側は、使い切った手でも加算を足して指し続ける */
    isTimeExempt?: (side: Player) => boolean;
    /** 時間切れ時に呼ばれるコールバック */
    onTimeExpired: (side: Player) => Promise<void>;
    /** matchEndedRef (時間切れ判定の重複防止用) */
    matchEndedRef: { current: boolean };
    /** 時計処理のエラー通知（任意） */
    onClockError?: (message: string) => void;
}

/**
 * useClockManager の返り値
 */
interface UseClockManagerReturn {
    /** 現在の時計状態 */
    clocks: TickState;
    /** 現在の時計状態への参照（リアルタイム参照用） */
    clocksRef: { readonly current: TickState };
    /** 時計をリセットする */
    resetClocks: (startTick: boolean) => void;
    /** 保存してあった残り時間に戻す（時計は止めたまま） */
    restoreClocks: (left: Record<Player, { mainMs: number; byoyomiMs: number }>) => void;
    /** 次の手番に時計を更新する（秒読み時間をリセット） */
    updateClocksForNextTurn: (nextTurn: Player, options?: ClockTurnOptions) => void;
    /** いま指した手が、指す前に時間切れになっていたか */
    hasExpiredAtMove: (mover: Player) => boolean;
    /** 時計を停止する */
    stopTicking: () => void;
    /** 時計を開始する */
    startTicking: (turn: Player) => void;
}

/**
 * TickState を初期化する
 */
export function initialTick(settings: ClockSettings): TickState {
    return {
        sente: clockStateOf(settings.sente),
        gote: clockStateOf(settings.gote),
        ticking: null,
        lastUpdatedAt: Date.now(),
    };
}

/** 経過時間を持ち時間から引き、使い切ったら秒読みから引く。両方 0 になったら時間切れ。 */
function spendTime(
    state: ClockState,
    elapsedMs: number,
): { mainMs: number; byoyomiMs: number; expired: boolean } {
    let mainMs = state.mainMs - elapsedMs;
    let byoyomiMs = state.byoyomiMs;
    if (mainMs < 0) {
        byoyomiMs = Math.max(0, byoyomiMs - Math.abs(mainMs));
        mainMs = 0;
    }
    return { mainMs, byoyomiMs, expired: mainMs <= 0 && byoyomiMs <= 0 };
}

function reportExpired(
    onTimeExpired: (side: Player) => Promise<void>,
    side: Player,
    onClockError?: (message: string) => void,
): void {
    try {
        Promise.resolve(onTimeExpired(side)).catch((err) => {
            console.error("時間切れ処理エラー:", err);
            onClockError?.(t("match.clock.timeoutHandlingError", { error: String(err) }));
        });
    } catch (err) {
        console.error("時間切れ処理エラー:", err);
        onClockError?.(t("match.clock.timeoutHandlingError", { error: String(err) }));
    }
}

function clockStateOf(setting: ClockSettings[Player]): ClockState {
    return {
        mainMs: setting.mainMs,
        byoyomiMs: setting.byoyomiMs,
        incrementMs: setting.enabled ? setting.incrementMs : 0,
    };
}

/**
 * 時計管理のカスタムフック
 *
 * ゲーム進行中の時間管理を行います。
 * - 持ち時間と秒読み時間の管理
 * - 定期的な時計の更新（200ms間隔）
 * - 時間切れの判定と通知
 *
 * @param props - フックの設定
 * @returns 時計状態と操作関数
 *
 * @example
 * ```typescript
 * const { clocks, resetClocks, updateClocksForNextTurn } = useClockManager({
 *   timeSettings: { sente: { mainMs: 600000, byoyomiMs: 10000, incrementMs: 0, enabled: true }, gote: { ... } },
 *   isMatchRunning: true,
 *   onTimeExpired: async (side) => {
 *     console.log(`${side} の時間切れ`);
 *   },
 *   matchEndedRef,
 * });
 * ```
 */
export function useClockManager({
    timeSettings,
    isMatchRunning,
    isTimeExempt,
    onTimeExpired,
    matchEndedRef,
    onClockError,
}: UseClockManagerProps): UseClockManagerReturn {
    const [clocks, setClocks] = useState<TickState>(() => initialTick(timeSettings));
    const clocksRef = useRef<TickState>(clocks);
    /** hasExpiredAtMove で測った、指した時刻 */
    const moveTimeRef = useRef<{ mover: Player; at: number } | null>(null);

    // onTimeExpired を ref に保存（依存配列の安定化）
    const onTimeExpiredRef = useRef(onTimeExpired);
    useEffect(() => {
        onTimeExpiredRef.current = onTimeExpired;
    }, [onTimeExpired]);
    const isTimeExemptRef = useRef(isTimeExempt);
    useEffect(() => {
        isTimeExemptRef.current = isTimeExempt;
    }, [isTimeExempt]);
    const canExpire = (side: Player): boolean => !isTimeExemptRef.current?.(side);

    /**
     * 時計をリセットする
     */
    // 時計の状態は ref と state を同時に書く（200ms ごとの更新が ref から次の状態を作るため）。
    // state から ref へ書き戻す effect は置かない。遅れて走る effect が、後から書いた手番や加算を
    // 古い状態で上書きし、時計が止まる。
    const writeClocks = (next: TickState) => {
        clocksRef.current = next;
        setClocks(next);
    };

    const resetClocks = (startTick: boolean) => {
        moveTimeRef.current = null;
        writeClocks({
            sente: clockStateOf(timeSettings.sente),
            gote: clockStateOf(timeSettings.gote),
            ticking: startTick ? "sente" : null,
            lastUpdatedAt: Date.now(),
        });
    };

    const restoreClocks = (left: Record<Player, { mainMs: number; byoyomiMs: number }>) => {
        moveTimeRef.current = null;
        const restored = (side: Player): ClockState => ({
            ...clockStateOf(timeSettings[side]),
            mainMs: left[side].mainMs,
            byoyomiMs: Math.min(left[side].byoyomiMs, timeSettings[side].byoyomiMs),
        });
        writeClocks({
            sente: restored("sente"),
            gote: restored("gote"),
            ticking: null,
            lastUpdatedAt: Date.now(),
        });
    };

    /**
     * 次の手番に時計を更新する（秒読み時間をリセット）
     */
    const updateClocksForNextTurn = (nextTurn: Player, options?: ClockTurnOptions) => {
        const mover: Player = nextTurn === "sente" ? "gote" : "sente";
        const measured = moveTimeRef.current;
        moveTimeRef.current = null;
        // 時計の最後の更新より前に測った時刻は、この手のものではない（拒否した手の残りなど）ので使わない。
        const now =
            options?.moved &&
            measured?.mover === mover &&
            measured.at >= clocksRef.current.lastUpdatedAt
                ? measured.at
                : Date.now();
        let prev = clocksRef.current;
        // 指した側の、最後の 200ms ごとの更新から指すまでの時間も引いてから加算する（時間切れもここで判定する）。
        let expired = false;
        if (
            options?.moved &&
            isMatchRunning &&
            prev.ticking === mover &&
            timeSettings[mover].enabled
        ) {
            const spent = spendTime(prev[mover], now - prev.lastUpdatedAt);
            expired = spent.expired && canExpire(mover);
            prev = {
                ...prev,
                [mover]: { ...prev[mover], mainMs: spent.mainMs, byoyomiMs: spent.byoyomiMs },
            };
        }
        const mainAfter = (side: Player): number => {
            const increment = prev[side].incrementMs;
            const earned = options?.moved && side === mover && !expired ? increment : 0;
            const revoked = (options?.undone?.[side] ?? 0) * increment;
            const left = prev[side].mainMs + earned;
            // 使った時間は戻らないので、加算を返すと 0 になることがある。戻した手を指せるだけは残す。
            return Math.max(Math.min(left, increment), left - revoked);
        };
        const next: TickState = {
            ...prev,
            sente: { ...prev.sente, mainMs: mainAfter("sente") },
            gote: { ...prev.gote, mainMs: mainAfter("gote") },
            ticking: nextTurn,
            lastUpdatedAt: now,
        };
        next[nextTurn] = { ...next[nextTurn], byoyomiMs: timeSettings[nextTurn].byoyomiMs };
        writeClocks(next);
        if (expired && !matchEndedRef.current) {
            reportExpired(onTimeExpiredRef.current, mover, onClockError);
        }
    };

    /**
     * いま指した手が、指す前に時間切れになっていたか（最後の 200ms ごとの更新から指すまでの端数も含める）。
     * 時間切れの手は盤や棋譜に足さないので、手を適用する前に聞く。
     */
    const hasExpiredAtMove = (mover: Player): boolean => {
        const now = Date.now();
        // 手番を移すときの精算もこの時刻で行う（別の時刻で測り直すと、その間に切れた手が棋譜に残る）。
        moveTimeRef.current = { mover, at: now };
        const prev = clocksRef.current;
        if (!isMatchRunning || prev.ticking !== mover || !timeSettings[mover].enabled) return false;
        if (!canExpire(mover)) return false;
        return spendTime(prev[mover], now - prev.lastUpdatedAt).expired;
    };

    /**
     * 時計を停止する
     */
    const stopTicking = () => {
        writeClocks({ ...clocksRef.current, ticking: null });
    };

    /**
     * 時計を開始する
     */
    const startTicking = (turn: Player) => {
        writeClocks({ ...clocksRef.current, ticking: turn, lastUpdatedAt: Date.now() });
    };

    // 時計の定期更新（200ms間隔）
    useEffect(() => {
        if (!isMatchRunning || !clocks.ticking || !timeSettings[clocks.ticking].enabled) return;

        const timer = setInterval(() => {
            const prev = clocksRef.current;
            // 手番は ref のほうが先に替わる。画面への反映前に走っても、時間無制限の側を時間切れにしない。
            if (!prev.ticking || !timeSettings[prev.ticking].enabled) return;

            const now = Date.now();
            const delta = now - prev.lastUpdatedAt;
            const side = prev.ticking;
            const current = prev[side];

            const spent = spendTime(current, delta);
            const nextState: TickState = {
                ...prev,
                [side]: { ...current, mainMs: spent.mainMs, byoyomiMs: spent.byoyomiMs },
                lastUpdatedAt: now,
            };
            clocksRef.current = nextState;
            // 指し手の精算は常に上の ref を使う。画面は切り上げ・切り捨ての表示と
            // 秒読み音のいずれかが変わる境目でだけ更新する。
            if (
                changedSeconds(current.mainMs, spent.mainMs) ||
                changedSeconds(current.byoyomiMs, spent.byoyomiMs) ||
                Math.ceil((current.mainMs + current.byoyomiMs) / 1000) !==
                    Math.ceil((spent.mainMs + spent.byoyomiMs) / 1000)
            )
                setClocks(nextState);

            // 注: matchEndedRef.current は endMatch 内で設定されるため、ここでは設定しない
            if (
                spent.expired &&
                isMatchRunning &&
                !matchEndedRef.current &&
                !isTimeExemptRef.current?.(side)
            ) {
                reportExpired(onTimeExpiredRef.current, side, onClockError);
            }
        }, CLOCK_UPDATE_INTERVAL_MS);

        return () => clearInterval(timer);
    }, [clocks.ticking, isMatchRunning, matchEndedRef, onClockError, timeSettings]);

    return {
        clocks,
        clocksRef,
        resetClocks,
        restoreClocks,
        updateClocksForNextTurn,
        hasExpiredAtMove,
        stopTicking,
        startTicking,
    };
}

function changedSeconds(before: number, after: number): boolean {
    return (
        Math.ceil(before / 1000) !== Math.ceil(after / 1000) ||
        Math.floor(before / 1000) !== Math.floor(after / 1000)
    );
}
