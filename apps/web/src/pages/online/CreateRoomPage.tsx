import type { CreateRoomRequest, CreateRoomResponse } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { onlineStartSfenProblem, PositionPresetSelector } from "@shogi/ui";
import { ChoiceInput, choiceButtonVariants } from "@shogi/ui/components/choice-group";
import { useNavigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { syncProfileDisplayNameIfNeeded, useAuthSession } from "../../hooks/useAuthSession";
import { getLocalPlayerName, saveLocalPlayerName } from "../../hooks/useLocalPlayerName";
import { rateLimitedMessage } from "../../lib/rateLimitMessage";
import { isUnauthorizedError } from "../../lib/sessionExpiredMessage";
import {
    startTurnstileCheck,
    type TurnstileCheck,
    type TurnstileStatus,
    turnstileSiteKey,
} from "../../lib/turnstile";
import { usageClient } from "../../platform/usage";
import { formatRoomTimeControl } from "./roomTimeControl";

type SubmitPhase = "idle" | "savingName" | "verifying" | "sending";

type TimeType = "byoyomi" | "fischer" | "unlimited";

const TIME_TYPE_OPTIONS: { value: TimeType; label: SimpleMessageId }[] = [
    { value: "byoyomi", label: "online.create.byoyomiClockLabel" },
    { value: "fischer", label: "online.create.fischerClockLabel" },
    { value: "unlimited", label: "online.create.unlimitedClockLabel" },
];

const TIME_TYPE_HINTS: Record<TimeType, SimpleMessageId> = {
    byoyomi: "online.create.byoyomiClockHint",
    fischer: "online.create.fischerClockHint",
    unlimited: "online.create.unlimitedClockHint",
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

type RoomClockFields = Pick<
    RoomFormState,
    "timeType" | "initialMinutes" | "byoyomiSeconds" | "fischerIncrementSeconds"
>;

const TIME_PRESETS = [
    { key: "standard", timeType: "byoyomi", initialMinutes: 10, byoyomiSeconds: 30 },
    { key: "short", timeType: "byoyomi", initialMinutes: 5, byoyomiSeconds: 30 },
    { key: "increment", timeType: "fischer", initialMinutes: 3, fischerIncrementSeconds: 2 },
    { key: "unlimited", timeType: "unlimited" },
] as const satisfies ReadonlyArray<{ key: string } & Partial<RoomClockFields>>;

type TimePreset = (typeof TIME_PRESETS)[number];

function roomTimeControl(settings: RoomClockFields): CreateRoomRequest["settings"]["timeControl"] {
    // サーバーは持ち時間・秒読みとも 0 の時計を、時間切れの無い対局として扱う
    return settings.timeType === "unlimited"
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
}

function matchesTimePreset(settings: RoomClockFields, preset: TimePreset): boolean {
    if (settings.timeType !== preset.timeType) return false;
    if (preset.timeType === "unlimited") return true;
    if (settings.initialMinutes !== preset.initialMinutes) return false;
    return preset.timeType === "byoyomi"
        ? settings.byoyomiSeconds === preset.byoyomiSeconds
        : settings.fischerIncrementSeconds === preset.fischerIncrementSeconds;
}

function buildCreateRoomRequest(settings: RoomFormState): CreateRoomRequest {
    return {
        settings: {
            startSfen: settings.startSfen,
            timeControl: roomTimeControl(settings),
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

function msProblem(reading: MsReading, label: string, unit: string): string | null {
    switch (reading.kind) {
        case "ok":
            return null;
        case "invalid":
            return t("online.create.invalidDuration", { field: label, unit });
        case "too-large":
            return t("online.create.durationTooLarge", { field: label });
        case "too-precise":
            return t("online.create.durationPrecision", { field: label, unit });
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
        msProblem(
            initialReading,
            t("online.create.mainTimeLabel"),
            t("online.create.minuteUnit"),
        ) ??
        (settings.timeType === "fischer" && initialMs === 0
            ? t("online.create.zeroFischerError")
            : null);
    const perMove = msProblem(
        perMoveReading,
        settings.timeType === "byoyomi"
            ? t("online.create.byoyomiInputLabel")
            : t("online.create.incrementInputLabel"),
        t("online.create.secondUnit"),
    );
    const combination =
        settings.timeType === "byoyomi" && initialMs === 0 && perMoveMs === 0
            ? t("online.create.zeroByoyomiError")
            : null;
    return { initialMinutes, perMove, combination };
}

function passRightsProblem(settings: RoomFormState): string | null {
    if (settings.passRightsCount === null) return null;
    return isIntegerIn(settings.passRightsCount, 1, MAX_PASS_RIGHTS)
        ? null
        : t("online.create.passRightsError", { maximum: MAX_PASS_RIGHTS });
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
              ? t("online.create.invalidSupportCount", { side })
              : !Number.isSafeInteger(count)
                ? t("online.create.supportCountTooLarge", { side })
                : null;
    const searchTimeReading = readMs(settings.aiSearchSeconds, 1000);
    const searchTimeMs = msOf(searchTimeReading);
    return {
        aiBLimitCount: countProblem(
            t("common.senteLabel"),
            settings.aiBMode,
            settings.aiBLimitCount,
        ),
        aiWLimitCount: countProblem(
            t("common.goteLabel"),
            settings.aiWMode,
            settings.aiWLimitCount,
        ),
        aiSearchSeconds:
            searchTimeReading.kind === "too-precise"
                ? t("online.create.supportTimePrecisionError")
                : searchTimeMs !== null &&
                    searchTimeMs >= 1000 &&
                    searchTimeMs <= MAX_AI_SEARCH_SECONDS * 1000
                  ? null
                  : t("online.create.supportTimeRangeError", { maximum: MAX_AI_SEARCH_SECONDS }),
    };
}

const NAME_HINT = "online.join.nameHint";
const NAME_REQUIRED_HINT = "online.create.nameRequiredDescription";
const CREATE_LABEL = "online.create.createButton";
const CREATING_LABEL = "online.create.creatingMessage";
const VERIFYING_LABEL = "online.create.confirmingMessage";
const SUBMIT_BUTTON_LABELS = [
    CREATE_LABEL,
    CREATING_LABEL,
    VERIFYING_LABEL,
] satisfies SimpleMessageId[];

// サーバーの理由は英語で、利用者が直す手がかりにならないので、状態コードごとに日本語の文にする。
// 400 は理由が返らないが、画面で止めきれない誤りは開始局面か、組み合わせの設定に残る
function describeCreateRoomError(res: Response, settings: RoomFormState): string {
    if (res.status === 429) return rateLimitedMessage();
    if (res.status === 403) return t("online.create.accessCheckError");
    if (res.status === 400) {
        const preset =
            settings.startSfen === "startpos" || settings.startSfen.startsWith("handicap:");
        return preset ? t("online.create.settingsError") : t("online.create.startPositionError");
    }
    return t("online.create.createError");
}

// 確認欄はチェックボックスが描かれるまで高さが 0 のままなので、高さが付いてから、
// ボタンと理由の文も見えるようにまとめて寄せる
function scrollIntoViewOnceSized(element: HTMLElement, area: HTMLElement): () => void {
    const scroll = () => area.scrollIntoView?.({ block: "nearest" });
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
    const aiSupportHint = t("online.create.supportHint", { maximum: MAX_AI_SEARCH_SECONDS });
    const navigate = useNavigate();
    const blockingReasonId = useId();
    const { session } = useAuthSession();
    const [settings, setSettings] = useState<RoomFormState>(DEFAULT_SETTINGS);
    const [timeDetailsOpen, setTimeDetailsOpen] = useState(false);
    const timeDetailsId = useId();
    const [sfenInputError, setSfenInputError] = useState<string | null>(null);
    const [submitPhase, setSubmitPhase] = useState<SubmitPhase>("idle");
    const isCreating = submitPhase !== "idle";
    const [error, setError] = useState<string | null>(null);
    const [verification, setVerification] = useState<TurnstileStatus>("pending");
    const [checkboxShown, setCheckboxShown] = useState(false);
    const verificationHintId = useId();
    const didAutofillNameRef = useRef(false);
    const turnstileContainerRef = useRef<HTMLDivElement>(null);
    const submitAreaRef = useRef<HTMLDivElement>(null);
    // 確認を待つあいだに画面を離れたら、確認を打ち切って部屋を作らない
    const submitAbortRef = useRef<AbortController | null>(null);
    const turnstileCheckRef = useRef<TurnstileCheck | null>(null);
    // 送った後に Turnstile が自動でやり直して操作を求めても、その結果は送信に使えないので求めない
    const verificationNeeded = verification === "interactive" && submitPhase !== "sending";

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

    // 送信時に待たせず、チェックが要る人には押す前に見せるため、画面を開いた時点で確認を始める
    useEffect(() => {
        const sitekey = turnstileSiteKey();
        const container = turnstileContainerRef.current;
        const check =
            sitekey && container
                ? startTurnstileCheck(container, sitekey, (status) => {
                      setVerification(status);
                      if (status === "interactive") setCheckboxShown(true);
                  })
                : null;
        turnstileCheckRef.current = check;
        return () => {
            submitAbortRef.current?.abort();
            check?.dispose();
            turnstileCheckRef.current = null;
        };
    }, []);

    // 押した後にチェックを求められたときだけ寄せる。押す前に寄せると、入力中の欄が画面から外れる
    const shouldRevealCheckbox = isCreating && verificationNeeded;
    useEffect(() => {
        const container = turnstileContainerRef.current;
        const area = submitAreaRef.current;
        if (!shouldRevealCheckbox || !container || !area) return;
        return scrollIntoViewOnceSized(container, area);
    }, [shouldRevealCheckbox]);

    async function takeTurnstileToken(): Promise<string | undefined> {
        const check = turnstileCheckRef.current;
        if (!check) return undefined;
        setSubmitPhase("verifying");
        return check.take();
    }

    function allowRetry(): void {
        turnstileCheckRef.current?.renew();
        setSubmitPhase("idle");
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
    const selectedPreset = TIME_PRESETS.find((preset) => matchesTimePreset(settings, preset));
    const customTimeLabel =
        !currentTimeProblem && !selectedPreset
            ? formatRoomTimeControl(roomTimeControl(settings), settings.timeType === "unlimited")
            : null;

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
    // SFEN の欄が誤りのあいだも、親には直前の正しい局面が残っているので、その局面では作らない
    const blockingReason = !trimmedName
        ? t("online.create.nameRequiredHint")
        : startSfenMissing || sfenInputError
          ? t("online.create.sfenRequiredHint")
          : startSfenProblem
            ? t("online.create.startPositionRequiredHint")
            : currentTimeProblem
              ? t("online.create.clockRequiredHint")
              : currentPassRightsProblem
                ? t("online.create.passRightsRequiredHint")
                : currentAiProblem
                  ? t("online.create.supportRequiredHint")
                  : null;

    // 押せない理由が出ているあいだは、前に断られた理由より今直すべきことを出す
    const shownError = blockingReason ? null : error;

    // 断られた文と、続けて出る確認の案内が、画面の下端で切れないよう寄せる
    const refusalNoticeCount = shownError ? (verificationNeeded ? 2 : 1) : 0;
    useEffect(() => {
        if (refusalNoticeCount === 0) return;
        submitAreaRef.current?.scrollIntoView?.({ block: "nearest" });
    }, [refusalNoticeCount]);

    async function handleSubmit(): Promise<void> {
        if (blockingReason) return;
        setSubmitPhase("savingName");
        setError(null);
        if (!session?.authenticated) saveLocalPlayerName(trimmedName);
        const requestBody = buildCreateRoomRequest(settings);
        const abort = new AbortController();
        submitAbortRef.current = abort;

        try {
            await syncProfileDisplayNameIfNeeded(session, trimmedName);
        } catch (saveError) {
            setError(
                isUnauthorizedError(saveError)
                    ? t("common.sessionExpiredError")
                    : t("online.create.saveNameError"),
            );
            setSubmitPhase("idle");
            return;
        }

        await takeTurnstileToken()
            .then((turnstileToken) => {
                if (abort.signal.aborted) return null;
                setSubmitPhase("sending");
                return fetch("/api/rooms", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(
                        turnstileToken ? { ...requestBody, turnstileToken } : requestBody,
                    ),
                });
            })
            .then(async (res) => {
                if (!res) return;
                if (!res.ok) {
                    setError(describeCreateRoomError(res, settings));
                    allowRetry();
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
                setError(t("online.create.networkError"));
                allowRetry();
            });
    }

    const labelClass = "text-sm font-medium text-wafuu-sumi";
    const toggleLabelClass = `${labelClass} flex min-h-8 cursor-pointer items-center gap-1.5`;
    const hintClass = "text-xs text-wafuu-sumi-light";
    const fieldLabelClass = "min-w-0 text-sm text-wafuu-sumi";
    const inputClass =
        "flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
    const numberInputClass =
        "h-10 rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-[invalid=true]:border-destructive";
    const numberValue = (value: number) => (Number.isNaN(value) ? "" : value);
    const problemClass = (problem: string | null) =>
        `text-xs ${problem ? "text-destructive" : "text-wafuu-sumi-light"}`;

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.online.label"), to: "/online" },
                    { label: t("online.create.heading") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer width="form">
                <PageHeading
                    title={t("online.create.heading")}
                    description={t("online.create.description")}
                />

                {/* 確認や応答を待つ間に変えた設定は送られないので、送り終えるまで設定を触れなくする。
                    disabled だと全体が薄くなって止まったように見えるので inert にする。
                    contents にして並びは外側の縦並びのまま */}
                <fieldset inert={isCreating} className="contents">
                    <div className="flex flex-col gap-2">
                        <label htmlFor="player-name" className={labelClass}>
                            {t("online.create.nameLabel")}
                            <span className="text-destructive">*</span>
                        </label>
                        <input
                            id="player-name"
                            type="text"
                            value={settings.name}
                            onChange={(e) => set("name", e.target.value)}
                            placeholder={t("online.create.playerNameLabel")}
                            maxLength={20}
                            required
                            aria-describedby="player-name-hint"
                            className={inputClass}
                        />
                        {/* 長いほうの文を見えないまま重ねて枠の高さにし、名前を入れて文が短くなっても下の欄を動かさない */}
                        <div className={`grid ${hintClass}`}>
                            <p aria-hidden="true" className="invisible col-start-1 row-start-1">
                                {t(NAME_REQUIRED_HINT)}
                            </p>
                            <p id="player-name-hint" className="col-start-1 row-start-1">
                                {t(trimmedName ? NAME_HINT : NAME_REQUIRED_HINT)}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2">
                        <span className={labelClass}>{t("online.create.startPositionLabel")}</span>
                        <PositionPresetSelector
                            value={settings.startSfen}
                            onChange={(v) => set("startSfen", v)}
                            problem={startSfenProblem}
                            onInputErrorChange={(inputError) => {
                                setSfenInputError(inputError);
                                if (inputError) setError(null);
                            }}
                        />
                    </div>

                    <fieldset className="min-w-0 space-y-2">
                        <legend className={`${labelClass} mb-2`}>
                            {t("online.create.clockLabel")}
                        </legend>
                        <div className="grid grid-cols-2 gap-2">
                            {TIME_PRESETS.map((preset) => {
                                const { key, ...clock } = preset;
                                const checked = selectedPreset?.key === key;
                                return (
                                    <label key={key} className="relative flex min-w-0">
                                        <input
                                            type="radio"
                                            name="clock-preset"
                                            checked={checked}
                                            className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
                                            onChange={() => {
                                                setError(null);
                                                setSettings((previous) => ({
                                                    ...previous,
                                                    ...clock,
                                                }));
                                            }}
                                        />
                                        <span
                                            className={cn(
                                                choiceButtonVariants({
                                                    size: "card",
                                                    selected: checked,
                                                }),
                                                "min-h-11 w-full justify-center text-sm leading-snug wrap-break-word peer-focus-visible:focus-ring peer-disabled:opacity-50",
                                            )}
                                        >
                                            {formatRoomTimeControl(
                                                roomTimeControl({ ...DEFAULT_SETTINGS, ...clock }),
                                                clock.timeType === "unlimited",
                                            )}
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                        <button
                            type="button"
                            aria-expanded={timeDetailsOpen}
                            aria-controls={timeDetailsId}
                            onClick={() => setTimeDetailsOpen((open) => !open)}
                            className="grid min-h-10 w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 rounded text-left text-sm text-wafuu-sumi-light focus-visible:focus-ring disabled:opacity-50"
                        >
                            <span className="inline-flex items-center gap-1">
                                <span
                                    aria-hidden
                                    className={cn(
                                        "mx-1 h-2 w-2 shrink-0 border-r border-b border-current",
                                        timeDetailsOpen ? "-rotate-135" : "rotate-45",
                                    )}
                                />
                                {t("match.playLayout.advancedSettingsButton")}
                            </span>
                            {customTimeLabel && (
                                <span className="min-w-0 wrap-break-word text-right text-xs leading-snug tabular-nums text-wafuu-sumi">
                                    {customTimeLabel}
                                </span>
                            )}
                        </button>
                        <div id={timeDetailsId} hidden={!timeDetailsOpen}>
                            <div className="flex flex-col gap-2">
                                <div className="flex flex-wrap gap-1.5">
                                    {TIME_TYPE_OPTIONS.map((option) => (
                                        <ChoiceInput
                                            key={option.value}
                                            type="radio"
                                            name="time-type"
                                            value={option.value}
                                            checked={settings.timeType === option.value}
                                            onChange={() => set("timeType", option.value)}
                                        >
                                            {t(option.label)}
                                        </ChoiceInput>
                                    ))}
                                </div>
                                {settings.timeType !== "unlimited" && (
                                    // ラベル列をいちばん長いラベルの幅にして入力欄の左端をそろえる。幅が足りなければ
                                    // ラベル列だけが縮んで折り返し、入力欄と単位は同じ行に残る
                                    <div className="grid w-fit max-w-full grid-cols-[minmax(0,max-content)_auto_auto] items-center gap-x-2 gap-y-2">
                                        <label
                                            htmlFor="initial-minutes"
                                            className={fieldLabelClass}
                                        >
                                            {t("online.create.mainTimeLabel")}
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
                                                set(
                                                    "initialMinutes",
                                                    parseNumberField(e.target.value),
                                                )
                                            }
                                            aria-invalid={timeFieldInvalid("initialMinutes")}
                                            aria-describedby={`${timeFieldDescription("initialMinutes")} time-initial-unit`}
                                            className={`w-20 ${numberInputClass}`}
                                        />
                                        <span
                                            id="time-initial-unit"
                                            className="text-sm text-wafuu-sumi-light"
                                        >
                                            {t("online.create.minuteUnit")}
                                        </span>
                                        {settings.timeType === "byoyomi" ? (
                                            <>
                                                <label
                                                    htmlFor="byoyomi-seconds"
                                                    className={fieldLabelClass}
                                                >
                                                    {t("online.create.byoyomiInputLabel")}
                                                </label>
                                                <input
                                                    id="byoyomi-seconds"
                                                    // 方式のラジオ「秒読み」と名前が重ならないよう、欄の名前だけ「秒読みの秒数」にする
                                                    aria-label={t(
                                                        "online.create.byoyomiSecondsLabel",
                                                    )}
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
                                                    className="text-sm text-wafuu-sumi-light"
                                                >
                                                    {t("online.create.secondUnit")}
                                                </span>
                                            </>
                                        ) : (
                                            <>
                                                <label
                                                    htmlFor="fischer-increment"
                                                    className={fieldLabelClass}
                                                >
                                                    {t("online.create.incrementLabel")}
                                                </label>
                                                <input
                                                    id="fischer-increment"
                                                    type="number"
                                                    inputMode="decimal"
                                                    min={0}
                                                    max={SPINNER_MAX_PER_MOVE_SECONDS}
                                                    step="any"
                                                    value={numberValue(
                                                        settings.fischerIncrementSeconds,
                                                    )}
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
                                                    className="text-sm text-wafuu-sumi-light"
                                                >
                                                    {t("online.create.secondUnit")}
                                                </span>
                                            </>
                                        )}
                                    </div>
                                )}

                                <p
                                    id="time-hint"
                                    className={
                                        currentTimeProblem
                                            ? "sr-only"
                                            : "min-h-8 text-xs text-wafuu-sumi-light"
                                    }
                                >
                                    {t(TIME_TYPE_HINTS[settings.timeType])}
                                </p>
                            </div>
                        </div>
                        <div aria-live="polite" className="text-xs empty:absolute">
                            {timeProblemList.map(([id, message]) => (
                                <p key={id} id={id} className="text-destructive">
                                    {message}
                                </p>
                            ))}
                        </div>
                    </fieldset>

                    <div className="flex flex-col gap-2">
                        <span className={labelClass}>{t("online.create.passRightsLabel")}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <ChoiceInput
                                type="radio"
                                name="pass-rights"
                                checked={settings.passRightsCount === null}
                                onChange={() => set("passRightsCount", null)}
                            >
                                {t("online.create.noPassRightsLabel")}
                            </ChoiceInput>
                            <ChoiceInput
                                type="radio"
                                name="pass-rights"
                                checked={settings.passRightsCount !== null}
                                onChange={() => set("passRightsCount", 1)}
                            >
                                {t("online.create.allowPassRightsLabel")}
                            </ChoiceInput>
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
                                    aria-label={t("online.create.passRightsCountLabel")}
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
                                <span className="text-sm text-wafuu-sumi-light">
                                    {t("online.create.countUnit")}
                                </span>
                            </div>
                        </div>
                        <p
                            id="pass-rights-hint"
                            aria-live="polite"
                            className={`min-h-8 ${problemClass(currentPassRightsProblem)}`}
                        >
                            {currentPassRightsProblem ??
                                t("online.create.passRightsHint", { maximum: MAX_PASS_RIGHTS })}
                        </p>
                    </div>

                    <div className="flex flex-col gap-2">
                        <label className={toggleLabelClass}>
                            <input
                                id="takeback"
                                type="checkbox"
                                checked={settings.takeback}
                                onChange={(e) => set("takeback", e.target.checked)}
                                aria-describedby="takeback-hint"
                                className="h-4 w-4 accent-wafuu-shu"
                            />
                            {t("online.create.takebackLabel")}
                        </label>
                        <p id="takeback-hint" className={hintClass}>
                            {t("online.create.takebackHint")}
                        </p>
                    </div>

                    <div className="flex flex-col gap-2">
                        <label className={toggleLabelClass}>
                            <input
                                id="ai-support"
                                type="checkbox"
                                checked={settings.aiSupportEnabled}
                                onChange={(e) => set("aiSupportEnabled", e.target.checked)}
                                aria-describedby="ai-support-description"
                                className="h-4 w-4 accent-wafuu-shu"
                            />
                            {t("online.create.supportLabel")}
                        </label>
                        <p id="ai-support-description" className={hintClass}>
                            {t("online.create.supportDescription")}
                        </p>
                        {/* 子の設定は使わないときも出したまま無効にし、切り替えで下の欄を動かさない。
                            枠では囲まず、左の線と字下げでチェックボックスの下に入っていることを示す */}
                        <fieldset
                            disabled={!settings.aiSupportEnabled}
                            aria-label={t("online.create.supportSettingsLabel")}
                            className="group ml-1.5 flex flex-col gap-3 border-l-2 border-border pl-4"
                        >
                            {(
                                [
                                    [
                                        t("online.create.senteSupportLabel"),
                                        "aiBMode",
                                        "aiBLimitCount",
                                    ],
                                    [
                                        t("online.create.goteSupportLabel"),
                                        "aiWMode",
                                        "aiWLimitCount",
                                    ],
                                ] as const
                            ).map(([label, modeKey, countKey]) => (
                                <fieldset key={modeKey} className="flex flex-col gap-1">
                                    <legend className="text-xs font-medium text-wafuu-sumi-light group-disabled:opacity-50">
                                        {t("online.create.supportCountLabel", { side: label })}
                                    </legend>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {(["unlimited", "limited"] as const).map((mode) => (
                                            <ChoiceInput
                                                key={mode}
                                                type="radio"
                                                name={modeKey}
                                                checked={settings[modeKey] === mode}
                                                onChange={() => set(modeKey, mode)}
                                            >
                                                {mode === "unlimited"
                                                    ? t("online.create.unlimitedSupportLabel")
                                                    : t("online.create.limitedSupportLabel")}
                                            </ChoiceInput>
                                        ))}
                                        {/* 「何回でも」でも回数の欄を見えないまま置き、選び直しで行の高さを変えない */}
                                        <div
                                            aria-hidden={
                                                settings[modeKey] !== "limited" || undefined
                                            }
                                            className={`flex items-center gap-2 group-disabled:opacity-50 ${
                                                settings[modeKey] === "limited" ? "" : "invisible"
                                            }`}
                                        >
                                            <input
                                                type="number"
                                                inputMode="numeric"
                                                min={0}
                                                max={SPINNER_MAX_AI_LIMIT_COUNT}
                                                aria-label={t("online.create.supportCountLabel", {
                                                    side: label,
                                                })}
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
                                            <span className="text-sm text-wafuu-sumi-light">
                                                {t("online.create.countUnit")}
                                            </span>
                                        </div>
                                    </div>
                                </fieldset>
                            ))}
                            <div className="flex items-center gap-2 group-disabled:opacity-50">
                                <label htmlFor="ai-search-time" className="text-sm text-wafuu-sumi">
                                    {t("online.create.supportTimeLabel")}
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
                                    className="text-sm text-wafuu-sumi-light"
                                >
                                    {t("online.create.secondUnit")}
                                </span>
                            </div>
                            {/* 説明と欄ごとの理由を同じ枠で入れ替える。理由は欄ごとに結び、正しい欄が結ぶ説明は読み上げ用に残す。
                                説明と、入れてある値で出うる理由をすべて見えないまま重ねて高いほうを枠の高さにし、
                                AI サポートや回数の決め方を切り替えても下のボタンを動かさない。
                                重ねる理由は疑似要素の文字にし、本文の理由と同じ文が二重に読み取られないようにする */}
                            <div className="grid min-h-8 text-xs">
                                <p aria-hidden="true" className="invisible col-start-1 row-start-1">
                                    {aiSupportHint}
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
                                            currentAiProblem ? "sr-only" : "text-wafuu-sumi-light"
                                        }
                                    >
                                        {aiSupportHint}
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

                <div ref={submitAreaRef} className="flex scroll-mb-4 flex-col">
                    {/* チェックが要ると判定されたときだけ Turnstile が枠を出す。一度出たら高さを残し、
                        済ませた後や取り直しの間にボタンを動かさない */}
                    <div
                        ref={turnstileContainerRef}
                        className={checkboxShown ? "mb-2 min-h-[65px]" : undefined}
                    />
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
                        <button
                            type="button"
                            onClick={() => void handleSubmit()}
                            disabled={isCreating || blockingReason !== null || verificationNeeded}
                            aria-busy={isCreating}
                            aria-describedby={
                                blockingReason
                                    ? blockingReasonId
                                    : verificationNeeded
                                      ? verificationHintId
                                      : undefined
                            }
                            className={cn(
                                "shrink-0 rounded-md bg-primary px-3 py-3 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                                !isCreating && "disabled:opacity-50",
                            )}
                        >
                            {/* どの文言に替わってもボタンの大きさを変えないよう、全部を見えない形で重ねて場所を取る */}
                            <span className="grid">
                                {SUBMIT_BUTTON_LABELS.map((label) => (
                                    <span
                                        key={label}
                                        aria-hidden="true"
                                        className="invisible col-start-1 row-start-1 flex items-center justify-center gap-2"
                                    >
                                        {label !== CREATE_LABEL && (
                                            <span className="size-4 shrink-0" />
                                        )}
                                        {t(label)}
                                    </span>
                                ))}
                                <span className="col-start-1 row-start-1 flex items-center justify-center gap-2">
                                    {isCreating && (
                                        <span
                                            aria-hidden="true"
                                            className="size-4 shrink-0 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin"
                                        />
                                    )}
                                    {t(
                                        submitPhase === "verifying" || shouldRevealCheckbox
                                            ? VERIFYING_LABEL
                                            : isCreating
                                              ? CREATING_LABEL
                                              : CREATE_LABEL,
                                    )}
                                </span>
                            </span>
                        </button>
                        {/* 文が何行になってもボタンを動かさないよう、ボタンの高さの中で中央に置き、あふれる分は下へ伸ばす */}
                        <div className="sm:flex sm:min-h-11 sm:flex-col sm:justify-center">
                            <p
                                id={blockingReasonId}
                                role={shownError ? "alert" : undefined}
                                aria-live={shownError ? undefined : "polite"}
                                className={cn(
                                    "min-h-4 text-balance [word-break:auto-phrase]",
                                    shownError ? "text-sm text-destructive" : hintClass,
                                    !shownError &&
                                        !blockingReason &&
                                        (verificationNeeded ? "sr-only" : "invisible"),
                                )}
                            >
                                {shownError ?? blockingReason}
                            </p>
                            {verificationNeeded && !blockingReason && (
                                <p
                                    id={verificationHintId}
                                    className={cn(hintClass, shownError && "mt-1")}
                                >
                                    {t("online.create.confirmationHint")}
                                </p>
                            )}
                        </div>
                    </div>
                    <p role="status" className="sr-only">
                        {verificationNeeded ? t("online.create.confirmationError") : ""}
                    </p>
                </div>
            </PageContainer>
        </>
    );
}
