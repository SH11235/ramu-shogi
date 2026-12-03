import type { CreateRoomRequest, CreateRoomResponse } from "@shogi/api-contract";
import { onlineStartSfenProblem, PositionPresetSelector } from "@shogi/ui";
import { useNavigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { syncProfileDisplayNameIfNeeded, useAuthSession } from "../../hooks/useAuthSession";
import { getLocalPlayerName, saveLocalPlayerName } from "../../hooks/useLocalPlayerName";
import { RATE_LIMITED_MESSAGE } from "../../lib/rateLimitMessage";
import { isUnauthorizedError, SESSION_EXPIRED_MESSAGE } from "../../lib/sessionExpiredMessage";
import { loadTurnstile, requestTurnstileToken, turnstileSiteKey } from "../../lib/turnstile";
import { usageClient } from "../../platform/usage";

type TimeType = "byoyomi" | "fischer" | "unlimited";

const TIME_TYPE_OPTIONS: { value: TimeType; label: string }[] = [
    { value: "byoyomi", label: "秒読み" },
    { value: "fischer", label: "フィッシャー" },
    { value: "unlimited", label: "無制限" },
];

const TIME_TYPE_HINTS: Record<TimeType, string> = {
    byoyomi: "持ち時間を使い切ったあとは、1 手ごとに秒読みの時間内で指します",
    fischer: "1 手指すごとに、決めた秒数だけ持ち時間が増えます",
    unlimited: "時間切れの無い対局です",
};

// 入力欄の矢印で動かせる範囲。送る値の上限ではないので、検査には使わない
const SPINNER_MAX_INITIAL_MINUTES = 180;
const SPINNER_MAX_PER_MOVE_SECONDS = 300;
const SPINNER_MAX_AI_LIMIT_COUNT = 20;
const MAX_PASS_RIGHTS = 10;
const MAX_AI_SEARCH_SECONDS = 10;

interface RoomFormState {
    name: string;
    timeType: TimeType;
    initialMinutes: number;
    byoyomiSeconds: number;
    fischerIncrementSeconds: number;
    startSfen: string;
    passRightsCount: number | null;
    takeback: boolean;
    aiSupportEnabled: boolean;
    aiBMode: "unlimited" | "limited";
    aiWMode: "unlimited" | "limited";
    aiBLimitCount: number;
    aiWLimitCount: number;
    aiSearchSeconds: number;
}

const DEFAULT_SETTINGS: RoomFormState = {
    name: "",
    timeType: "byoyomi",
    initialMinutes: 10,
    byoyomiSeconds: 30,
    fischerIncrementSeconds: 10,
    startSfen: "startpos",
    passRightsCount: null,
    takeback: false,
    aiSupportEnabled: false,
    aiBMode: "unlimited",
    aiWMode: "unlimited",
    aiBLimitCount: 5,
    aiWLimitCount: 5,
    aiSearchSeconds: 5,
};

function buildCreateRoomRequest(settings: RoomFormState): CreateRoomRequest {
    // サーバーは持ち時間・秒読みとも 0 の時計を、時間切れの無い対局として扱う
    const timeControl =
        settings.timeType === "unlimited"
            ? { type: "byoyomi" as const, initialMs: 0, byoyomiMs: 0 }
            : settings.timeType === "byoyomi"
              ? {
                    type: "byoyomi" as const,
                    initialMs: sendMs(settings.initialMinutes, 60_000),
                    byoyomiMs: sendMs(settings.byoyomiSeconds, 1000),
                }
              : {
                    type: "fischer" as const,
                    initialMs: sendMs(settings.initialMinutes, 60_000),
                    fischerIncrementMs: sendMs(settings.fischerIncrementSeconds, 1000),
                };

    return {
        settings: {
            startSfen: settings.startSfen,
            timeControl,
            passRights:
                settings.passRightsCount !== null
                    ? { initialCount: settings.passRightsCount }
                    : null,
            takeback: settings.takeback,
            aiSupport: settings.aiSupportEnabled
                ? {
                      b: {
                          mode: settings.aiBMode,
                          limitCount:
                              settings.aiBMode === "limited" ? settings.aiBLimitCount : null,
                      },
                      w: {
                          mode: settings.aiWMode,
                          limitCount:
                              settings.aiWMode === "limited" ? settings.aiWLimitCount : null,
                      },
                      searchDepth: null,
                      searchTimeMs: sendMs(settings.aiSearchSeconds, 1000),
                  }
                : null,
        },
    };
}

// 数の欄が空や数でないときは NaN を持ち、0 に置き換えずに理由を出す
function parseNumberField(text: string): number {
    return text.trim() === "" ? Number.NaN : Number(text);
}

function isIntegerIn(value: number, min: number, max: number): boolean {
    return Number.isInteger(value) && value >= min && value <= max;
}

// 時間の欄は、入れた値をミリ秒に変えて整数になれば受け付ける（0.5 分や 0.5 秒も送れる）。
// 浮動小数の掛け算で丸めると 0.9999999999 秒が 1000 ミリ秒になって下限をすり抜けるので、
// 値を十進の桁のまま掛けて割り切れるかを見る。安全な整数を超える値はサーバーが拒むので止める
type MsReading =
    | { kind: "ok"; ms: number }
    | { kind: "invalid" }
    | { kind: "too-large" }
    | { kind: "too-precise" };

function readMs(value: number, unitMs: number): MsReading {
    if (Number.isNaN(value) || value < 0) return { kind: "invalid" };
    if (!Number.isFinite(value)) return { kind: "too-large" };
    // String は値を一意に戻せる最短の十進表記を返す（1e-7 のような指数表記も含む）
    const match = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(value));
    if (!match) return { kind: "invalid" };
    const [, intPart, fracPart = "", expPart = "0"] = match;
    const exponent = Number(expPart) - fracPart.length;
    const scaled = BigInt(intPart + fracPart) * BigInt(unitMs);
    let ms: bigint;
    if (exponent >= 0) {
        ms = scaled * 10n ** BigInt(exponent);
    } else {
        const divisor = 10n ** BigInt(-exponent);
        if (scaled % divisor !== 0n) return { kind: "too-precise" };
        ms = scaled / divisor;
    }
    if (ms > BigInt(Number.MAX_SAFE_INTEGER)) return { kind: "too-large" };
    return { kind: "ok", ms: Number(ms) };
}

function msOf(reading: MsReading): number | null {
    return reading.kind === "ok" ? reading.ms : null;
}

function sendMs(value: number, unitMs: number): number {
    return msOf(readMs(value, unitMs)) ?? 0;
}

function msProblem(reading: MsReading, label: string, unit: "分" | "秒"): string | null {
    switch (reading.kind) {
        case "ok":
            return null;
        case "invalid":
            return `${label}は 0 以上の数で入れてください（0.5 ${unit}のような小数も使えます）`;
        case "too-large":
            return `${label}が大きすぎます。もっと小さい数で入れてください`;
        case "too-precise":
            return `${label}の小数は 0.001 ${unit}単位までにしてください`;
    }
}

interface TimeProblems {
    initialMinutes: string | null;
    perMove: string | null;
    /** 秒読みで両方 0 のように、欄それぞれは正しくても組み合わせで止めるときの理由。両方の欄に結ぶ */
    combination: string | null;
}

const TIME_ERROR_IDS: Record<keyof TimeProblems, string> = {
    initialMinutes: "time-initial-error",
    perMove: "time-per-move-error",
    combination: "time-combination-error",
};

function timeProblems(settings: RoomFormState): TimeProblems {
    const none = { initialMinutes: null, perMove: null, combination: null };
    if (settings.timeType === "unlimited") return none;
    const initialReading = readMs(settings.initialMinutes, 60_000);
    const perMoveReading = readMs(
        settings.timeType === "byoyomi"
            ? settings.byoyomiSeconds
            : settings.fischerIncrementSeconds,
        1000,
    );
    const initialMs = msOf(initialReading);
    const perMoveMs = msOf(perMoveReading);
    // 0 かどうかは送る値（ミリ秒）で決める。持ち時間 0 のフィッシャーや、持ち時間・秒読みとも 0 の
    // 秒読みは、サーバーが時間切れの無い対局として扱ってしまう
    const initialMinutes =
        msProblem(initialReading, "持ち時間", "分") ??
        (settings.timeType === "fischer" && initialMs === 0
            ? "フィッシャーでは持ち時間を 0 にはできません。時間を決めずに指すなら「無制限」を選んでください"
            : null);
    const perMove = msProblem(
        perMoveReading,
        settings.timeType === "byoyomi" ? "秒読み" : "1 手ごとの加算",
        "秒",
    );
    const combination =
        settings.timeType === "byoyomi" && initialMs === 0 && perMoveMs === 0
            ? "持ち時間と秒読みを両方 0 にはできません。時間を決めずに指すなら「無制限」を選んでください"
            : null;
    return { initialMinutes, perMove, combination };
}

function passRightsProblem(settings: RoomFormState): string | null {
    if (settings.passRightsCount === null) return null;
    return isIntegerIn(settings.passRightsCount, 1, MAX_PASS_RIGHTS)
        ? null
        : `パス権の回数は 1〜${MAX_PASS_RIGHTS} 回の整数で入れてください`;
}

interface AiSupportProblems {
    aiBLimitCount: string | null;
    aiWLimitCount: string | null;
    aiSearchSeconds: string | null;
}

const AI_ERROR_IDS: Record<keyof AiSupportProblems, string> = {
    aiBLimitCount: "ai-b-limit-error",
    aiWLimitCount: "ai-w-limit-error",
    aiSearchSeconds: "ai-search-time-error",
};

function aiSupportProblems(settings: RoomFormState): AiSupportProblems {
    if (!settings.aiSupportEnabled)
        return { aiBLimitCount: null, aiWLimitCount: null, aiSearchSeconds: null };
    // 0 回は「その側は AI に聞けない」設定としてサーバーが受け付ける
    const countProblem = (side: string, mode: RoomFormState["aiBMode"], count: number) =>
        mode !== "limited"
            ? null
            : !(Number.isInteger(count) && count >= 0)
              ? `${side}の回数は 0 以上の整数で入れてください`
              : !Number.isSafeInteger(count)
                ? `${side}の回数が大きすぎます。もっと小さい数で入れてください`
                : null;
    const searchTimeReading = readMs(settings.aiSearchSeconds, 1000);
    const searchTimeMs = msOf(searchTimeReading);
    return {
        aiBLimitCount: countProblem("先手", settings.aiBMode, settings.aiBLimitCount),
        aiWLimitCount: countProblem("後手", settings.aiWMode, settings.aiWLimitCount),
        aiSearchSeconds:
            searchTimeReading.kind === "too-precise"
                ? "考える時間の小数は 0.001 秒単位までにしてください"
                : searchTimeMs !== null &&
                    searchTimeMs >= 1000 &&
                    searchTimeMs <= MAX_AI_SEARCH_SECONDS * 1000
                  ? null
                  : `考える時間は 1〜${MAX_AI_SEARCH_SECONDS} 秒で入れてください（1.5 秒のような小数も使えます）`,
    };
}

const NAME_HINT = "相手と観戦する人に表示されます";
const NAME_REQUIRED_HINT = `必ず入れてください。${NAME_HINT}`;
const AI_SUPPORT_HINT = `回数は 0 回以上（0 回なら聞けません）、考える時間は 1〜${MAX_AI_SEARCH_SECONDS} 秒`;
const CREATE_LABEL = "ルームを作る";
const CREATING_LABEL = "作成中...";
const VERIFICATION_NEEDED_LABEL = "下の確認を済ませてください";
const SUBMIT_BUTTON_LABELS = [CREATE_LABEL, CREATING_LABEL, VERIFICATION_NEEDED_LABEL];

const RETRY_LATER_MESSAGE = "ルームを作れませんでした。時間をおいてもう一度お試しください";
const ACCESS_CHECK_FAILED_MESSAGE =
    "アクセスの確認に失敗しました。ページを再読み込みしてからもう一度お試しください";
const PRESET_REJECTED_MESSAGE =
    "この設定ではルームを作れません。持ち時間・パス権・AI サポートの設定を見直してください";
const CUSTOM_SFEN_REJECTED_MESSAGE =
    "この開始局面ではルームを作れません。SFEN の駒の配置・手番・持ち駒・手数を確認してください";
const NAME_SAVE_FAILED_MESSAGE = "名前を保存できませんでした。名前を見直してもう一度お試しください";
const NETWORK_FAILED_MESSAGE = "ルームを作れませんでした。通信を確かめてもう一度お試しください";
// ボタンの上の枠の高さは、出しうる文のうち最も長いものに合わせる
const SUBMIT_MESSAGES = [
    RETRY_LATER_MESSAGE,
    ACCESS_CHECK_FAILED_MESSAGE,
    PRESET_REJECTED_MESSAGE,
    CUSTOM_SFEN_REJECTED_MESSAGE,
    NAME_SAVE_FAILED_MESSAGE,
    SESSION_EXPIRED_MESSAGE,
    NETWORK_FAILED_MESSAGE,
    RATE_LIMITED_MESSAGE,
];

// サーバーの理由は英語で、利用者が直す手がかりにならないので、状態コードごとに日本語の文にする。
// 400 は理由が返らないが、画面で止めきれない誤りは開始局面か、組み合わせの設定に残る
function describeCreateRoomError(res: Response, settings: RoomFormState): string {
    if (res.status === 429) return RATE_LIMITED_MESSAGE;
    if (res.status === 403) return ACCESS_CHECK_FAILED_MESSAGE;
    if (res.status === 400) {
        const preset =
            settings.startSfen === "startpos" || settings.startSfen.startsWith("handicap:");
        return preset ? PRESET_REJECTED_MESSAGE : CUSTOM_SFEN_REJECTED_MESSAGE;
    }
    return RETRY_LATER_MESSAGE;
}

// 確認欄はボタンの後ろに出て、チェックボックスが描かれるまで高さが 0 のまま。
// 高さが付く前に寄せると、ボタンが画面下端にあるときチェックボックスが画面の外に残る
function scrollIntoViewOnceSized(element: HTMLElement): () => void {
    const scroll = () => element.scrollIntoView?.({ block: "nearest" });
    if (element.getBoundingClientRect().height > 0 || typeof ResizeObserver === "undefined") {
        scroll();
        return () => {};
    }
    const observer = new ResizeObserver(() => {
        if (element.getBoundingClientRect().height === 0) return;
        observer.disconnect();
        scroll();
    });
    observer.observe(element);
    return () => observer.disconnect();
}

export default function CreateRoomPage(): ReactElement {
    const navigate = useNavigate();
    const { session } = useAuthSession();
    const [settings, setSettings] = useState<RoomFormState>(DEFAULT_SETTINGS);
    const [sfenInputError, setSfenInputError] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [verificationNeeded, setVerificationNeeded] = useState(false);
    const didAutofillNameRef = useRef(false);
    const turnstileContainerRef = useRef<HTMLDivElement>(null);
    // 確認を待つあいだに画面を離れたら、確認を打ち切って部屋を作らない
    const submitAbortRef = useRef<AbortController | null>(null);

    function set<K extends keyof RoomFormState>(key: K, value: RoomFormState[K]): void {
        // 断られた理由は、設定を変えたあとには当てはまらないかもしれない
        setError(null);
        setSettings((prev) => ({ ...prev, [key]: value }));
    }

    useEffect(() => {
        if (didAutofillNameRef.current) return;

        const autofillName = session?.authenticated
            ? session.user.displayName
            : getLocalPlayerName();

        if (!autofillName.trim()) return;

        setSettings((prev) => {
            if (prev.name.trim()) return prev;
            didAutofillNameRef.current = true;
            return { ...prev, name: autofillName };
        });
    }, [session]);

    // 送信時の待ちを減らすため、画面を開いた時点で script だけ読んでおく
    useEffect(() => {
        if (turnstileSiteKey()) loadTurnstile().catch(() => undefined);
        return () => submitAbortRef.current?.abort();
    }, []);

    async function fetchTurnstileToken(signal: AbortSignal): Promise<string | undefined> {
        const sitekey = turnstileSiteKey();
        if (!sitekey) return undefined;
        let stopScrollWait = () => {};
        try {
            const api = await loadTurnstile();
            const container = turnstileContainerRef.current;
            if (!container || signal.aborted) return undefined;
            return await requestTurnstileToken(api, container, sitekey, signal, () => {
                setVerificationNeeded(true);
                stopScrollWait = scrollIntoViewOnceSized(container);
            });
        } catch {
            return undefined;
        } finally {
            stopScrollWait();
            setVerificationNeeded(false);
        }
    }

    // "" は SFEN 直接入力の局面がまだ決まっていない印で、サーバーへ送れる開始局面ではない。
    // 平手などに置き換えて作ると、選んだ覚えの無い局面の部屋ができる
    const startSfenMissing = settings.startSfen === "";
    const startSfenProblem = onlineStartSfenProblem(settings.startSfen);

    const timeFieldProblems = timeProblems(settings);
    const timeProblemList = (Object.keys(TIME_ERROR_IDS) as (keyof TimeProblems)[])
        .map((key) => [TIME_ERROR_IDS[key], timeFieldProblems[key]] as const)
        .filter((entry): entry is readonly [string, string] => entry[1] !== null);
    const currentTimeProblem = timeProblemList.length > 0;
    // 欄の誤りを先に、組み合わせの誤りを次に結び、どちらも無ければ方式の説明に結ぶ
    const timeFieldDescription = (field: "initialMinutes" | "perMove") =>
        timeFieldProblems[field]
            ? TIME_ERROR_IDS[field]
            : timeFieldProblems.combination
              ? TIME_ERROR_IDS.combination
              : "time-hint";
    const timeFieldInvalid = (field: "initialMinutes" | "perMove") =>
        timeFieldProblems[field] !== null || timeFieldProblems.combination !== null;
    const currentPassRightsProblem = passRightsProblem(settings);
    const aiProblems = aiSupportProblems(settings);
    const aiProblemList = (Object.keys(AI_ERROR_IDS) as (keyof AiSupportProblems)[])
        .map((key) => [AI_ERROR_IDS[key], aiProblems[key]] as const)
        .filter((entry): entry is readonly [string, string] => entry[1] !== null);
    const currentAiProblem = aiProblemList.length > 0;
    // 使わないあいだや「何回でも」のあいだも、入れてある値で出うる理由の分だけ枠の高さを取っておく
    const potentialAiProblems = aiSupportProblems({
        ...settings,
        aiSupportEnabled: true,
        aiBMode: "limited",
        aiWMode: "limited",
    });
    const potentialAiProblemList = (Object.keys(AI_ERROR_IDS) as (keyof AiSupportProblems)[])
        .map((key) => [AI_ERROR_IDS[key], potentialAiProblems[key]] as const)
        .filter((entry): entry is readonly [string, string] => entry[1] !== null);
    const trimmedName = settings.name.trim();
    // 欄が画面の外にあっても何を直せばよいか分かるよう、押せない理由をボタンの上にも出す。
    // SFEN の欄が誤りのあいだも、親には直前の正しい局面が残っているので、その局面では作らない
    const blockingReason = !trimmedName
        ? "名前を入れるとルームを作れます"
        : startSfenMissing || sfenInputError
          ? "開始局面の SFEN を正しく入れるとルームを作れます"
          : startSfenProblem
            ? "開始局面を直すとルームを作れます"
            : currentTimeProblem
              ? "持ち時間の設定を直すとルームを作れます"
              : currentPassRightsProblem
                ? "パス権の回数を直すとルームを作れます"
                : currentAiProblem
                  ? "AI サポートの設定を直すとルームを作れます"
                  : null;

    // 押せない理由が出ているあいだは、前に断られた理由より今直すべきことを出す
    const shownError = blockingReason ? null : error;

    async function handleSubmit(): Promise<void> {
        if (blockingReason) return;
        setIsCreating(true);
        setError(null);
        if (!session?.authenticated) saveLocalPlayerName(trimmedName);
        const requestBody = buildCreateRoomRequest(settings);
        const abort = new AbortController();
        submitAbortRef.current = abort;

        try {
            await syncProfileDisplayNameIfNeeded(session, trimmedName);
        } catch (saveError) {
            setError(
                isUnauthorizedError(saveError) ? SESSION_EXPIRED_MESSAGE : NAME_SAVE_FAILED_MESSAGE,
            );
            setIsCreating(false);
            return;
        }

        await fetchTurnstileToken(abort.signal)
            .then((turnstileToken) =>
                abort.signal.aborted
                    ? null
                    : fetch("/api/rooms", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify(
                              turnstileToken ? { ...requestBody, turnstileToken } : requestBody,
                          ),
                      }),
            )
            .then(async (res) => {
                if (!res) return;
                if (!res.ok) {
                    setError(describeCreateRoomError(res, settings));
                    setIsCreating(false);
                    return;
                }

                const data = (await res.json()) as CreateRoomResponse;
                usageClient.track("online_room", { action: "create" });
                // 応答を待つあいだに別の画面へ移っていたら、そこから引き戻さない
                if (abort.signal.aborted) return;
                await navigate({
                    to: "/online/$roomId",
                    params: { roomId: data.roomId },
                    search: { name: undefined, seat: undefined, mode: undefined },
                });
            })
            .catch(() => {
                setError(NETWORK_FAILED_MESSAGE);
                setIsCreating(false);
            });
    }

    const labelClass = "text-sm font-medium text-foreground";
    const hintClass = "text-xs text-muted-foreground";
    const radioLabelClass = "flex min-h-9 cursor-pointer items-center gap-2";
    const toggleLabelClass = `${labelClass} flex min-h-9 cursor-pointer items-center`;
    const fieldLabelClass = "min-w-0 text-sm text-foreground";
    const inputClass =
        "flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
    const numberInputClass =
        "h-10 rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-[invalid=true]:border-destructive";
    const numberValue = (value: number) => (Number.isNaN(value) ? "" : value);
    const problemClass = (problem: string | null) =>
        `text-xs ${problem ? "text-destructive" : "text-muted-foreground"}`;

    return (
        <>
            <PageHeader
                items={[
                    { label: "ラム将棋", to: "/" },
                    { label: "オンライン対局", to: "/online" },
                    { label: "ルームを作る" },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="form">
                <PageHeading
                    title="ルームを作る"
                    description="作ると招待リンクができます。リンクを相手に送ると、同じルームで対局できます。"
                />

                {/* 確認や応答を待つ間に変えた設定は送られないので、送り終えるまで設定を触れなくする。
                    contents にして並びは外側の縦並びのまま */}
                <fieldset disabled={isCreating} className="contents">
                    <div className="flex flex-col gap-2">
                        <label htmlFor="player-name" className={labelClass}>
                            あなたの名前 <span className="text-destructive">*</span>
                        </label>
                        <input
                            id="player-name"
                            type="text"
                            value={settings.name}
                            onChange={(e) => set("name", e.target.value)}
                            placeholder="プレイヤー名"
                            maxLength={20}
                            required
                            aria-describedby="player-name-hint"
                            className={inputClass}
                        />
                        {/* 長いほうの文を見えないまま重ねて枠の高さにし、名前を入れて文が短くなっても下の欄を動かさない */}
                        <div className={`grid ${hintClass}`}>
                            <p aria-hidden="true" className="invisible col-start-1 row-start-1">
                                {NAME_REQUIRED_HINT}
                            </p>
                            <p id="player-name-hint" className="col-start-1 row-start-1">
                                {trimmedName ? NAME_HINT : NAME_REQUIRED_HINT}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2">
                        <span className={labelClass}>開始局面</span>
                        <PositionPresetSelector
                            value={settings.startSfen}
                            disabled={isCreating}
                            onChange={(v) => set("startSfen", v)}
                            problem={startSfenProblem}
                            onInputErrorChange={(inputError) => {
                                setSfenInputError(inputError);
                                if (inputError) setError(null);
                            }}
                        />
                    </div>

                    <div className="flex flex-col gap-2">
                        <span className={labelClass}>持ち時間（先手・後手で同じ）</span>
                        <div className="flex flex-wrap gap-x-5">
                            {TIME_TYPE_OPTIONS.map((option) => (
                                <label key={option.value} className={radioLabelClass}>
                                    <input
                                        type="radio"
                                        name="time-type"
                                        value={option.value}
                                        checked={settings.timeType === option.value}
                                        onChange={() => set("timeType", option.value)}
                                        className="accent-primary"
                                    />
                                    <span className="text-sm text-foreground">{option.label}</span>
                                </label>
                            ))}
                        </div>
                        {settings.timeType !== "unlimited" && (
                            // ラベル列をいちばん長いラベルの幅にして入力欄の左端をそろえる。幅が足りなければ
                            // ラベル列だけが縮んで折り返し、入力欄と単位は同じ行に残る
                            <div className="grid w-fit max-w-full grid-cols-[minmax(0,max-content)_auto_auto] items-center gap-x-2 gap-y-2">
                                <label htmlFor="initial-minutes" className={fieldLabelClass}>
                                    持ち時間
                                </label>
                                <input
                                    id="initial-minutes"
                                    type="number"
                                    inputMode="decimal"
                                    min={0}
                                    max={SPINNER_MAX_INITIAL_MINUTES}
                                    step="any"
                                    value={numberValue(settings.initialMinutes)}
                                    onChange={(e) =>
                                        set("initialMinutes", parseNumberField(e.target.value))
                                    }
                                    aria-invalid={timeFieldInvalid("initialMinutes")}
                                    aria-describedby={`${timeFieldDescription("initialMinutes")} time-initial-unit`}
                                    className={`w-20 ${numberInputClass}`}
                                />
                                <span
                                    id="time-initial-unit"
                                    className="text-sm text-muted-foreground"
                                >
                                    分
                                </span>
                                {settings.timeType === "byoyomi" ? (
                                    <>
                                        <label
                                            htmlFor="byoyomi-seconds"
                                            className={fieldLabelClass}
                                        >
                                            秒読み
                                        </label>
                                        <input
                                            id="byoyomi-seconds"
                                            // 方式のラジオ「秒読み」と名前が重ならないよう、欄の名前だけ「秒読みの秒数」にする
                                            aria-label="秒読みの秒数"
                                            type="number"
                                            inputMode="decimal"
                                            min={0}
                                            max={SPINNER_MAX_PER_MOVE_SECONDS}
                                            step="any"
                                            value={numberValue(settings.byoyomiSeconds)}
                                            onChange={(e) =>
                                                set(
                                                    "byoyomiSeconds",
                                                    parseNumberField(e.target.value),
                                                )
                                            }
                                            aria-invalid={timeFieldInvalid("perMove")}
                                            aria-describedby={`${timeFieldDescription("perMove")} time-per-move-unit`}
                                            className={`w-20 ${numberInputClass}`}
                                        />
                                        <span
                                            id="time-per-move-unit"
                                            className="text-sm text-muted-foreground"
                                        >
                                            秒
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        <label
                                            htmlFor="fischer-increment"
                                            className={fieldLabelClass}
                                        >
                                            1 手ごとに加算
                                        </label>
                                        <input
                                            id="fischer-increment"
                                            type="number"
                                            inputMode="decimal"
                                            min={0}
                                            max={SPINNER_MAX_PER_MOVE_SECONDS}
                                            step="any"
                                            value={numberValue(settings.fischerIncrementSeconds)}
                                            onChange={(e) =>
                                                set(
                                                    "fischerIncrementSeconds",
                                                    parseNumberField(e.target.value),
                                                )
                                            }
                                            aria-invalid={timeFieldInvalid("perMove")}
                                            aria-describedby={`${timeFieldDescription("perMove")} time-per-move-unit`}
                                            className={`w-20 ${numberInputClass}`}
                                        />
                                        <span
                                            id="time-per-move-unit"
                                            className="text-sm text-muted-foreground"
                                        >
                                            秒
                                        </span>
                                    </>
                                )}
                            </div>
                        )}
                        {/* 方式の説明と欄ごとの理由を同じ枠で入れ替え、長い理由の 2 行分を先に取っておく。
                        正しい欄が結ぶ説明は、理由が出ているあいだも読み上げ用に残す */}
                        <div aria-live="polite" className="min-h-8 text-xs">
                            <p
                                id="time-hint"
                                className={currentTimeProblem ? "sr-only" : "text-muted-foreground"}
                            >
                                {TIME_TYPE_HINTS[settings.timeType]}
                            </p>
                            {timeProblemList.map(([id, message]) => (
                                <p key={id} id={id} className="text-destructive">
                                    {message}
                                </p>
                            ))}
                        </div>
                    </div>

                    <div className="flex flex-col gap-2">
                        <span className={labelClass}>パス権</span>
                        <div className="flex flex-wrap items-center gap-x-5">
                            <label className={radioLabelClass}>
                                <input
                                    type="radio"
                                    name="pass-rights"
                                    checked={settings.passRightsCount === null}
                                    onChange={() => set("passRightsCount", null)}
                                    className="accent-primary"
                                />
                                <span className="text-sm text-foreground">なし</span>
                            </label>
                            <label className={radioLabelClass}>
                                <input
                                    type="radio"
                                    name="pass-rights"
                                    checked={settings.passRightsCount !== null}
                                    onChange={() => set("passRightsCount", 1)}
                                    className="accent-primary"
                                />
                                <span className="text-sm text-foreground">あり</span>
                            </label>
                            {/* 「なし」でも回数の欄を見えないまま置き、選び直しで下の欄を動かさない */}
                            <div
                                aria-hidden={settings.passRightsCount === null || undefined}
                                className={`flex items-center gap-2 ${
                                    settings.passRightsCount === null ? "invisible" : ""
                                }`}
                            >
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={MAX_PASS_RIGHTS}
                                    id="pass-rights-count"
                                    disabled={settings.passRightsCount === null}
                                    aria-label="パス権の回数"
                                    value={
                                        settings.passRightsCount === null
                                            ? ""
                                            : numberValue(settings.passRightsCount)
                                    }
                                    onChange={(e) =>
                                        set("passRightsCount", parseNumberField(e.target.value))
                                    }
                                    aria-invalid={currentPassRightsProblem !== null}
                                    aria-describedby="pass-rights-hint"
                                    className={`w-16 ${numberInputClass}`}
                                />
                                <span className="text-sm text-muted-foreground">回</span>
                            </div>
                        </div>
                        <p
                            id="pass-rights-hint"
                            aria-live="polite"
                            className={`min-h-8 ${problemClass(currentPassRightsProblem)}`}
                        >
                            {currentPassRightsProblem ??
                                `自分の手番で指さずに、相手へ手番を渡せる回数です（1〜${MAX_PASS_RIGHTS} 回）`}
                        </p>
                    </div>

                    {/* 見出しをそのままチェックボックスの名前にし、説明は名前の列にそろえて下に置く */}
                    <div className="grid grid-cols-[auto_1fr] items-center gap-x-2">
                        <input
                            id="takeback"
                            type="checkbox"
                            checked={settings.takeback}
                            onChange={(e) => set("takeback", e.target.checked)}
                            aria-describedby="takeback-hint"
                            className="accent-primary"
                        />
                        <label htmlFor="takeback" className={toggleLabelClass}>
                            待った
                        </label>
                        <p id="takeback-hint" className={`col-start-2 ${hintClass}`}>
                            相手が認めると、直前の手を取り消せます
                        </p>
                    </div>

                    <div className="grid grid-cols-[auto_1fr] items-center gap-x-2">
                        <input
                            id="ai-support"
                            type="checkbox"
                            checked={settings.aiSupportEnabled}
                            onChange={(e) => set("aiSupportEnabled", e.target.checked)}
                            aria-describedby="ai-support-description"
                            className="accent-primary"
                        />
                        <label htmlFor="ai-support" className={toggleLabelClass}>
                            AI サポート
                        </label>
                        <p id="ai-support-description" className={`col-start-2 ${hintClass}`}>
                            対局中に、AI
                            へ候補手と評価値を聞けます。聞ける回数は先手・後手で別に決められます
                        </p>
                        {/* 子の設定は使わないときも出したまま無効にし、切り替えで下の欄を動かさない。
                            枠では囲まず、左の線と字下げでチェックボックスの下に入っていることを示す */}
                        <fieldset
                            disabled={!settings.aiSupportEnabled}
                            aria-label="AI サポートの設定"
                            className="group col-span-2 mt-3 ml-1.5 flex flex-col gap-3 border-l-2 border-border pl-4"
                        >
                            {(
                                [
                                    ["先手（▲）", "aiBMode", "aiBLimitCount"],
                                    ["後手（△）", "aiWMode", "aiWLimitCount"],
                                ] as const
                            ).map(([label, modeKey, countKey]) => (
                                <fieldset
                                    key={modeKey}
                                    className="flex flex-col gap-1 group-disabled:opacity-50"
                                >
                                    <legend className="text-xs font-medium text-muted-foreground">
                                        {label}が AI に聞ける回数
                                    </legend>
                                    <div className="flex flex-wrap items-center gap-x-4">
                                        {(["unlimited", "limited"] as const).map((mode) => (
                                            <label key={mode} className={radioLabelClass}>
                                                <input
                                                    type="radio"
                                                    name={modeKey}
                                                    checked={settings[modeKey] === mode}
                                                    onChange={() => set(modeKey, mode)}
                                                    className="accent-primary"
                                                />
                                                <span className="text-sm text-foreground">
                                                    {mode === "unlimited"
                                                        ? "何回でも"
                                                        : "回数を決める"}
                                                </span>
                                            </label>
                                        ))}
                                        {/* 「何回でも」でも回数の欄を見えないまま置き、選び直しで行の高さを変えない */}
                                        <div
                                            aria-hidden={
                                                settings[modeKey] !== "limited" || undefined
                                            }
                                            className={`flex items-center gap-2 ${
                                                settings[modeKey] === "limited" ? "" : "invisible"
                                            }`}
                                        >
                                            <input
                                                type="number"
                                                inputMode="numeric"
                                                min={0}
                                                max={SPINNER_MAX_AI_LIMIT_COUNT}
                                                aria-label={`${label}が AI に聞ける回数`}
                                                value={numberValue(settings[countKey])}
                                                onChange={(e) =>
                                                    set(countKey, parseNumberField(e.target.value))
                                                }
                                                aria-invalid={aiProblems[countKey] !== null}
                                                aria-describedby={
                                                    aiProblems[countKey]
                                                        ? AI_ERROR_IDS[countKey]
                                                        : "ai-support-hint"
                                                }
                                                className={`w-16 ${numberInputClass}`}
                                            />
                                            <span className="text-sm text-muted-foreground">
                                                回
                                            </span>
                                        </div>
                                    </div>
                                </fieldset>
                            ))}
                            <div className="flex items-center gap-2 group-disabled:opacity-50">
                                <label htmlFor="ai-search-time" className="text-sm text-foreground">
                                    1 回に考える時間
                                </label>
                                <input
                                    id="ai-search-time"
                                    type="number"
                                    inputMode="decimal"
                                    min={1}
                                    max={MAX_AI_SEARCH_SECONDS}
                                    step="any"
                                    value={numberValue(settings.aiSearchSeconds)}
                                    onChange={(e) =>
                                        set("aiSearchSeconds", parseNumberField(e.target.value))
                                    }
                                    aria-invalid={aiProblems.aiSearchSeconds !== null}
                                    aria-describedby={`${
                                        aiProblems.aiSearchSeconds
                                            ? AI_ERROR_IDS.aiSearchSeconds
                                            : "ai-support-hint"
                                    } ai-search-time-unit`}
                                    className={`w-16 ${numberInputClass}`}
                                />
                                <span
                                    id="ai-search-time-unit"
                                    className="text-sm text-muted-foreground"
                                >
                                    秒
                                </span>
                            </div>
                            {/* 説明と欄ごとの理由を同じ枠で入れ替える。理由は欄ごとに結び、正しい欄が結ぶ説明は読み上げ用に残す。
                                説明と、入れてある値で出うる理由をすべて見えないまま重ねて高いほうを枠の高さにし、
                                AI サポートや回数の決め方を切り替えても下のボタンを動かさない。
                                重ねる理由は疑似要素の文字にし、本文の理由と同じ文が二重に読み取られないようにする */}
                            <div className="grid min-h-8 text-xs">
                                <p aria-hidden="true" className="invisible col-start-1 row-start-1">
                                    {AI_SUPPORT_HINT}
                                </p>
                                <div
                                    aria-hidden="true"
                                    className="invisible col-start-1 row-start-1"
                                >
                                    {potentialAiProblemList.map(([id, message]) => (
                                        <p
                                            key={id}
                                            data-text={message}
                                            className="before:content-[attr(data-text)]"
                                        />
                                    ))}
                                </div>
                                <div aria-live="polite" className="col-start-1 row-start-1">
                                    <p
                                        id="ai-support-hint"
                                        className={
                                            currentAiProblem ? "sr-only" : "text-muted-foreground"
                                        }
                                    >
                                        {AI_SUPPORT_HINT}
                                    </p>
                                    {aiProblemList.map(([id, message]) => (
                                        <p key={id} id={id} className="text-destructive">
                                            {message}
                                        </p>
                                    ))}
                                </div>
                            </div>
                        </fieldset>
                    </div>
                </fieldset>

                {/* 断られた理由と押せない理由を同じ枠で入れ替える。出しうる文を見えない形で重ねて枠の高さにし、
                    どの文に替わってもボタンを動かさない */}
                <div className="flex flex-col gap-2">
                    <div className="grid text-sm">
                        {SUBMIT_MESSAGES.map((message) => (
                            <p
                                key={message}
                                aria-hidden="true"
                                className="invisible col-start-1 row-start-1"
                            >
                                {message}
                            </p>
                        ))}
                        <p
                            role={shownError ? "alert" : undefined}
                            aria-live="polite"
                            className={`col-start-1 row-start-1 self-end ${
                                shownError ? "text-destructive" : "text-muted-foreground"
                            }`}
                        >
                            {shownError ?? blockingReason}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => void handleSubmit()}
                        disabled={isCreating || blockingReason !== null}
                        className="w-full rounded-lg bg-primary py-3 text-base font-semibold text-primary-foreground shadow hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                        {/* どの文言に替わってもボタンの高さを変えないよう、全部を見えない形で重ねて高さを取る */}
                        <span className="grid">
                            {SUBMIT_BUTTON_LABELS.map((label) => (
                                <span
                                    key={label}
                                    aria-hidden="true"
                                    className="invisible col-start-1 row-start-1"
                                >
                                    {label}
                                </span>
                            ))}
                            <span className="col-start-1 row-start-1">
                                {verificationNeeded
                                    ? VERIFICATION_NEEDED_LABEL
                                    : isCreating
                                      ? CREATING_LABEL
                                      : CREATE_LABEL}
                            </span>
                        </span>
                    </button>
                    {/* 確認が必要と判定されたときだけ Turnstile がチェックボックスを出す。ボタンの後ろに置いてボタンを動かさない */}
                    <div ref={turnstileContainerRef} />
                    <p role="status" className="sr-only">
                        {verificationNeeded
                            ? "ルームを作る前に確認が必要です。ボタンの下のチェックボックスを押してください"
                            : ""}
                    </p>
                </div>
            </PageContainer>
        </>
    );
}
