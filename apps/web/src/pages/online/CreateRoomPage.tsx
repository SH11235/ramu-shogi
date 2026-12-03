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

const MAX_INITIAL_MINUTES = 180;
const MAX_PER_MOVE_SECONDS = 300;
const MAX_PASS_RIGHTS = 10;
const MAX_AI_LIMIT_COUNT = 20;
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
                    initialMs: settings.initialMinutes * 60_000,
                    byoyomiMs: settings.byoyomiSeconds * 1000,
                }
              : {
                    type: "fischer" as const,
                    initialMs: settings.initialMinutes * 60_000,
                    fischerIncrementMs: settings.fischerIncrementSeconds * 1000,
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
                      searchTimeMs: settings.aiSearchSeconds * 1000,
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

function timeProblem(settings: RoomFormState): string | null {
    if (settings.timeType === "unlimited") return null;
    if (!isIntegerIn(settings.initialMinutes, 0, MAX_INITIAL_MINUTES))
        return `持ち時間は 0〜${MAX_INITIAL_MINUTES} 分の整数で入れてください`;
    if (settings.timeType === "byoyomi") {
        if (!isIntegerIn(settings.byoyomiSeconds, 0, MAX_PER_MOVE_SECONDS))
            return `秒読みは 0〜${MAX_PER_MOVE_SECONDS} 秒の整数で入れてください`;
        if (settings.initialMinutes === 0 && settings.byoyomiSeconds === 0)
            return "持ち時間と秒読みを両方 0 にはできません。時間を決めずに指すなら「無制限」を選んでください";
        return null;
    }
    if (!isIntegerIn(settings.fischerIncrementSeconds, 0, MAX_PER_MOVE_SECONDS))
        return `1 手ごとの加算は 0〜${MAX_PER_MOVE_SECONDS} 秒の整数で入れてください`;
    // 持ち時間 0 のフィッシャーは、サーバーが時間切れの無い対局として扱ってしまう
    if (settings.initialMinutes === 0)
        return "フィッシャーでは持ち時間を 1 分以上にしてください。時間を決めずに指すなら「無制限」を選んでください";
    return null;
}

function passRightsProblem(settings: RoomFormState): string | null {
    if (settings.passRightsCount === null) return null;
    return isIntegerIn(settings.passRightsCount, 1, MAX_PASS_RIGHTS)
        ? null
        : `パス権の回数は 1〜${MAX_PASS_RIGHTS} 回の整数で入れてください`;
}

function aiSupportProblem(settings: RoomFormState): string | null {
    if (!settings.aiSupportEnabled) return null;
    // 0 回は「その側は AI に聞けない」設定としてサーバーが受け付ける
    const counts = [
        settings.aiBMode === "limited" ? settings.aiBLimitCount : 0,
        settings.aiWMode === "limited" ? settings.aiWLimitCount : 0,
    ];
    if (!counts.every((n) => isIntegerIn(n, 0, MAX_AI_LIMIT_COUNT)))
        return `回数は 0〜${MAX_AI_LIMIT_COUNT} 回の整数で入れてください`;
    if (!isIntegerIn(settings.aiSearchSeconds, 1, MAX_AI_SEARCH_SECONDS))
        return `考える時間は 1〜${MAX_AI_SEARCH_SECONDS} 秒の整数で入れてください`;
    return null;
}

const RETRY_LATER_MESSAGE = "部屋を作れませんでした。時間をおいてもう一度お試しください";

// サーバーの理由は英語で、利用者が直す手がかりにならないので、状態コードごとに日本語の文にする。
// 400 は理由が返らないが、画面で止めきれない誤りは開始局面か、組み合わせの設定に残る
function describeCreateRoomError(res: Response, settings: RoomFormState): string {
    if (res.status === 429) return RATE_LIMITED_MESSAGE;
    if (res.status === 403)
        return "アクセスの確認に失敗しました。ページを再読み込みしてからもう一度お試しください";
    if (res.status === 400) {
        const preset =
            settings.startSfen === "startpos" || settings.startSfen.startsWith("handicap:");
        return preset
            ? "この設定では部屋を作れません。持ち時間・パス権・AI サポートの設定を見直してください"
            : "この開始局面では部屋を作れません。SFEN の駒の配置・手番・持ち駒・手数を確認してください";
    }
    return RETRY_LATER_MESSAGE;
}

export default function CreateRoomPage(): ReactElement {
    const navigate = useNavigate();
    const { session } = useAuthSession();
    const [settings, setSettings] = useState<RoomFormState>(DEFAULT_SETTINGS);
    const [sfenInputError, setSfenInputError] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);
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
        try {
            const api = await loadTurnstile();
            const container = turnstileContainerRef.current;
            if (!container || signal.aborted) return undefined;
            return await requestTurnstileToken(api, container, sitekey, signal);
        } catch {
            return undefined;
        }
    }

    // "" は SFEN 直接入力の局面がまだ決まっていない印で、サーバーへ送れる開始局面ではない。
    // 平手などに置き換えて作ると、選んだ覚えの無い局面の部屋ができる
    const startSfenMissing = settings.startSfen === "";
    const startSfenProblem = onlineStartSfenProblem(settings.startSfen);

    const currentTimeProblem = timeProblem(settings);
    const currentPassRightsProblem = passRightsProblem(settings);
    const currentAiProblem = aiSupportProblem(settings);
    const trimmedName = settings.name.trim();
    // 欄が画面の外にあっても何を直せばよいか分かるよう、押せない理由をボタンの上にも出す。
    // SFEN の欄が誤りのあいだも、親には直前の正しい局面が残っているので、その局面では作らない
    const blockingReason = !trimmedName
        ? "名前を入れると部屋を作れます"
        : startSfenMissing || sfenInputError
          ? "開始局面の SFEN を正しく入れると部屋を作れます"
          : startSfenProblem
            ? "開始局面を直すと部屋を作れます"
            : currentTimeProblem
              ? "持ち時間の設定を直すと部屋を作れます"
              : currentPassRightsProblem
                ? "パス権の回数を直すと部屋を作れます"
                : currentAiProblem
                  ? "AI サポートの設定を直すと部屋を作れます"
                  : null;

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
        } catch {
            setError("名前を保存できませんでした。名前を見直してもう一度お試しください");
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
                setError("部屋を作れませんでした。通信を確かめてもう一度お試しください");
                setIsCreating(false);
            });
    }

    const labelClass = "text-sm font-medium text-foreground";
    const hintClass = "text-xs text-muted-foreground";
    const radioLabelClass = "flex min-h-9 cursor-pointer items-center gap-2";
    // 「1 手ごとに加算」が 1 行に収まる幅で、持ち時間・秒読みの欄の左端をそろえる
    const fieldLabelClass = "w-28 shrink-0 text-sm text-foreground";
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
                    { label: "部屋を作る" },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="form">
                <PageHeading
                    title="部屋を作る"
                    description="作ると招待リンクができます。リンクを相手に送ると、同じ部屋で対局できます。"
                />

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
                    <p id="player-name-hint" className={hintClass}>
                        {trimmedName
                            ? "相手と観戦する人に表示されます"
                            : "必ず入れてください。相手と観戦する人に表示されます"}
                    </p>
                </div>

                <div className="flex flex-col gap-2">
                    <span className={labelClass}>開始局面</span>
                    <PositionPresetSelector
                        value={settings.startSfen}
                        onChange={(v) => set("startSfen", v)}
                        problem={startSfenProblem}
                        onInputErrorChange={setSfenInputError}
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
                        <div className="flex flex-col gap-2">
                            <div className="flex items-center gap-2">
                                <label htmlFor="initial-minutes" className={fieldLabelClass}>
                                    持ち時間
                                </label>
                                <input
                                    id="initial-minutes"
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    max={MAX_INITIAL_MINUTES}
                                    value={numberValue(settings.initialMinutes)}
                                    onChange={(e) =>
                                        set("initialMinutes", parseNumberField(e.target.value))
                                    }
                                    aria-invalid={
                                        !isIntegerIn(
                                            settings.initialMinutes,
                                            0,
                                            MAX_INITIAL_MINUTES,
                                        )
                                    }
                                    aria-describedby="time-hint"
                                    className={`w-20 ${numberInputClass}`}
                                />
                                <span className="text-sm text-muted-foreground">分</span>
                            </div>
                            {settings.timeType === "byoyomi" ? (
                                <div className="flex items-center gap-2">
                                    <label htmlFor="byoyomi-seconds" className={fieldLabelClass}>
                                        秒読み
                                    </label>
                                    <input
                                        id="byoyomi-seconds"
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        max={MAX_PER_MOVE_SECONDS}
                                        value={numberValue(settings.byoyomiSeconds)}
                                        onChange={(e) =>
                                            set("byoyomiSeconds", parseNumberField(e.target.value))
                                        }
                                        aria-invalid={
                                            !isIntegerIn(
                                                settings.byoyomiSeconds,
                                                0,
                                                MAX_PER_MOVE_SECONDS,
                                            )
                                        }
                                        aria-describedby="time-hint"
                                        className={`w-20 ${numberInputClass}`}
                                    />
                                    <span className="text-sm text-muted-foreground">秒</span>
                                </div>
                            ) : (
                                <div className="flex items-center gap-2">
                                    <label htmlFor="fischer-increment" className={fieldLabelClass}>
                                        1 手ごとに加算
                                    </label>
                                    <input
                                        id="fischer-increment"
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        max={MAX_PER_MOVE_SECONDS}
                                        value={numberValue(settings.fischerIncrementSeconds)}
                                        onChange={(e) =>
                                            set(
                                                "fischerIncrementSeconds",
                                                parseNumberField(e.target.value),
                                            )
                                        }
                                        aria-invalid={
                                            !isIntegerIn(
                                                settings.fischerIncrementSeconds,
                                                0,
                                                MAX_PER_MOVE_SECONDS,
                                            )
                                        }
                                        aria-describedby="time-hint"
                                        className={`w-20 ${numberInputClass}`}
                                    />
                                    <span className="text-sm text-muted-foreground">秒</span>
                                </div>
                            )}
                        </div>
                    )}
                    {/* 方式の説明と押せない理由を同じ枠で入れ替え、長い理由の 2 行分を先に取っておく */}
                    <p
                        id="time-hint"
                        aria-live="polite"
                        className={`min-h-8 ${problemClass(currentTimeProblem)}`}
                    >
                        {currentTimeProblem ?? TIME_TYPE_HINTS[settings.timeType]}
                    </p>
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
                        {settings.passRightsCount !== null && (
                            <div className="flex items-center gap-2">
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={MAX_PASS_RIGHTS}
                                    aria-label="パス権の回数"
                                    value={numberValue(settings.passRightsCount)}
                                    onChange={(e) =>
                                        set("passRightsCount", parseNumberField(e.target.value))
                                    }
                                    aria-invalid={currentPassRightsProblem !== null}
                                    aria-describedby="pass-rights-hint"
                                    className={`w-16 ${numberInputClass}`}
                                />
                                <span className="text-sm text-muted-foreground">回</span>
                            </div>
                        )}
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

                <div className="flex flex-col gap-2">
                    <span className={labelClass}>待った</span>
                    <label className={radioLabelClass}>
                        <input
                            type="checkbox"
                            checked={settings.takeback}
                            onChange={(e) => set("takeback", e.target.checked)}
                            aria-describedby="takeback-hint"
                            className="accent-primary"
                        />
                        <span className="text-sm text-foreground">待ったを使えるようにする</span>
                    </label>
                    <p id="takeback-hint" className={hintClass}>
                        相手が認めると、直前の手を取り消せます
                    </p>
                </div>

                <div className="flex flex-col gap-2">
                    <span className={labelClass}>AI サポート</span>
                    <label className={radioLabelClass}>
                        <input
                            type="checkbox"
                            checked={settings.aiSupportEnabled}
                            onChange={(e) => set("aiSupportEnabled", e.target.checked)}
                            className="accent-primary"
                        />
                        <span className="text-sm text-foreground">
                            AI サポートを使えるようにする
                        </span>
                    </label>
                    <p className={hintClass}>
                        対局中に、AI
                        へ候補手と評価値を聞けます。聞ける回数は先手・後手で別に決められます
                    </p>
                    {settings.aiSupportEnabled && (
                        <div className="flex flex-col gap-3 rounded-md border border-border bg-muted/30 p-3">
                            {(
                                [
                                    ["先手（▲）", "aiBMode", "aiBLimitCount"],
                                    ["後手（△）", "aiWMode", "aiWLimitCount"],
                                ] as const
                            ).map(([label, modeKey, countKey]) => (
                                <fieldset key={modeKey} className="flex flex-col gap-1">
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
                                        {settings[modeKey] === "limited" && (
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="number"
                                                    inputMode="numeric"
                                                    min={0}
                                                    max={MAX_AI_LIMIT_COUNT}
                                                    aria-label={`${label}が AI に聞ける回数`}
                                                    value={numberValue(settings[countKey])}
                                                    onChange={(e) =>
                                                        set(
                                                            countKey,
                                                            parseNumberField(e.target.value),
                                                        )
                                                    }
                                                    aria-invalid={
                                                        !isIntegerIn(
                                                            settings[countKey],
                                                            0,
                                                            MAX_AI_LIMIT_COUNT,
                                                        )
                                                    }
                                                    aria-describedby="ai-support-hint"
                                                    className={`w-16 ${numberInputClass}`}
                                                />
                                                <span className="text-sm text-muted-foreground">
                                                    回
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                </fieldset>
                            ))}
                            <div className="flex items-center gap-2">
                                <label htmlFor="ai-search-time" className="text-sm text-foreground">
                                    1 回に考える時間
                                </label>
                                <input
                                    id="ai-search-time"
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    max={MAX_AI_SEARCH_SECONDS}
                                    value={numberValue(settings.aiSearchSeconds)}
                                    onChange={(e) =>
                                        set("aiSearchSeconds", parseNumberField(e.target.value))
                                    }
                                    aria-invalid={
                                        !isIntegerIn(
                                            settings.aiSearchSeconds,
                                            1,
                                            MAX_AI_SEARCH_SECONDS,
                                        )
                                    }
                                    aria-describedby="ai-support-hint"
                                    className={`w-16 ${numberInputClass}`}
                                />
                                <span className="text-sm text-muted-foreground">秒</span>
                            </div>
                            <p
                                id="ai-support-hint"
                                aria-live="polite"
                                className={`min-h-8 ${problemClass(currentAiProblem)}`}
                            >
                                {currentAiProblem ??
                                    `回数は 0〜${MAX_AI_LIMIT_COUNT} 回（0 回なら聞けません）、考える時間は 1〜${MAX_AI_SEARCH_SECONDS} 秒`}
                            </p>
                        </div>
                    )}
                </div>

                {/* 断られた理由と押せない理由を同じ枠で入れ替える。ふつうの理由が収まる 2 行分を取り、まれに長い文だけ枠を伸ばす */}
                <div className="flex flex-col gap-2">
                    <div className="flex min-h-10 items-end">
                        <p
                            role={error ? "alert" : undefined}
                            aria-live="polite"
                            className={`text-sm ${error ? "text-destructive" : "text-muted-foreground"}`}
                        >
                            {error ?? blockingReason}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => void handleSubmit()}
                        disabled={isCreating || blockingReason !== null}
                        className="w-full rounded-lg bg-primary py-3 text-base font-semibold text-primary-foreground shadow hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                        {isCreating ? "作成中..." : "部屋を作る"}
                    </button>
                    {/* 確認が必要と判定されたときだけ Turnstile がチェックボックスを出す。ボタンの後ろに置いてボタンを動かさない */}
                    <div ref={turnstileContainerRef} />
                </div>
            </PageContainer>
        </>
    );
}
