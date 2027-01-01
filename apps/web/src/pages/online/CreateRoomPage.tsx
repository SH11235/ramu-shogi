import type { CreateRoomRequest, CreateRoomResponse } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { onlineStartSfenProblem, PositionPresetSelector } from "@shogi/ui";
import { ChoiceInput, choiceButtonVariants } from "@shogi/ui/components/choice-group";
import { BottomSheet } from "@shogi/ui/components/shogi-match/components/BottomSheet";
import {
    ROOM_FORM_TWO_COLUMNS_QUERY,
    useMediaQuery,
} from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { useNavigate } from "@tanstack/react-router";
import type { ChangeEvent, ReactElement } from "react";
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
import { MessageSizers } from "./MessageSizers";
import { passRightsText, SeparatedItems } from "./RoomSettingsSummary";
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
type RoomTimeControl = CreateRoomRequest["settings"]["timeControl"];

const UNLIMITED_TIME_CONTROL: RoomTimeControl = { type: "byoyomi", initialMs: 0, byoyomiMs: 0 };

function roomTimeControl(settings: RoomClockFields): RoomTimeControl {
    if (settings.timeType === "unlimited") return UNLIMITED_TIME_CONTROL;
    const initialMs = sendMs(settings.initialMinutes, 60_000);
    if (settings.timeType === "byoyomi") {
        return { type: "byoyomi", initialMs, byoyomiMs: sendMs(settings.byoyomiSeconds, 1000) };
    }
    const fischerIncrementMs = sendMs(settings.fischerIncrementSeconds, 1000);
    if (initialMs === 0 && fischerIncrementMs === 0) return UNLIMITED_TIME_CONTROL;
    // サーバーは持ち時間 0 のフィッシャーを時間切れの無い対局として扱うので、加算の分を最初の持ち時間にする
    return { type: "fischer", initialMs: initialMs || fischerIncrementMs, fischerIncrementMs };
}

// サーバーは持ち時間・秒読みとも 0 の時計を、時間切れの無い対局として扱う
function isUnlimited(clock: RoomTimeControl): boolean {
    return clock.type === "byoyomi" && clock.initialMs === 0 && !clock.byoyomiMs;
}

function matchesTimePreset(settings: RoomClockFields, preset: TimePreset): boolean {
    if (preset.timeType === "unlimited") return isUnlimited(roomTimeControl(settings));
    if (settings.timeType !== preset.timeType) return false;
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

// 数の欄が空や数でないときは NaN として、0 に置き換えずに理由を出す
function parseNumberField(text: string): number {
    return text.trim() === "" ? Number.NaN : Number(text);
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

type NumberField = {
    [K in keyof RoomFormState]: number extends RoomFormState[K] ? K : never;
}[keyof RoomFormState];

type ClockNumberField = "initialMinutes" | "byoyomiSeconds" | "fischerIncrementSeconds";

function isClockField(field: NumberField): field is ClockNumberField {
    return (
        field === "initialMinutes" ||
        field === "byoyomiSeconds" ||
        field === "fischerIncrementSeconds"
    );
}

/** サーバーが受け付けない数なら、そのわけを返す */
function numberProblem(field: NumberField, value: number): string | null {
    switch (field) {
        case "initialMinutes":
            return msProblem(
                readMs(value, 60_000),
                t("online.create.mainTimeLabel"),
                t("online.create.minuteUnit"),
            );
        case "byoyomiSeconds":
        case "fischerIncrementSeconds":
            return msProblem(
                readMs(value, 1000),
                field === "byoyomiSeconds"
                    ? t("online.create.byoyomiInputLabel")
                    : t("online.create.incrementInputLabel"),
                t("online.create.secondUnit"),
            );
        case "passRightsCount":
            return Number.isInteger(value) && value >= 1 && value <= MAX_PASS_RIGHTS
                ? null
                : t("online.create.passRightsError", { maximum: MAX_PASS_RIGHTS });
        case "aiBLimitCount":
        case "aiWLimitCount": {
            const side = field === "aiBLimitCount" ? t("common.senteLabel") : t("common.goteLabel");
            // 0 回は「その側は AI に聞けない」設定としてサーバーが受け付ける
            if (!Number.isInteger(value) || value < 0)
                return t("online.create.invalidSupportCount", { side });
            return Number.isSafeInteger(value)
                ? null
                : t("online.create.supportCountTooLarge", { side });
        }
        case "aiSearchSeconds": {
            const reading = readMs(value, 1000);
            if (reading.kind === "too-precise") return t("online.create.supportTimePrecisionError");
            return reading.kind === "ok" &&
                reading.ms >= 1000 &&
                reading.ms <= MAX_AI_SEARCH_SECONDS * 1000
                ? null
                : t("online.create.supportTimeRangeError", { maximum: MAX_AI_SEARCH_SECONDS });
        }
    }
}

const NAME_HINT = "online.join.nameHint";
const NAME_REQUIRED_HINT = "online.create.nameRequiredDescription";
const CREATE_LABEL = "online.create.createButton";
const RESET_AND_CREATE_LABEL = "online.create.resetAndCreateButton";
const CREATING_LABEL = "online.create.creatingMessage";
const VERIFYING_LABEL = "online.create.confirmingMessage";
const SUBMIT_BUTTON_LABELS = [
    CREATE_LABEL,
    RESET_AND_CREATE_LABEL,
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

export default function CreateRoomPage(): ReactElement {
    const passRightsHint = t("online.create.passRightsHint", { maximum: MAX_PASS_RIGHTS });
    const aiSupportHint = t("online.create.supportHint", { maximum: MAX_AI_SEARCH_SECONDS });
    const navigate = useNavigate();
    const submitHintId = useId();
    const { session } = useAuthSession();
    // settings には、いつもそのまま部屋を作れる数だけを入れる。打っている途中の空や範囲の外の数は
    // draft に持ち、欄を離れたら settings の数に戻す
    const [settings, setSettings] = useState<RoomFormState>(DEFAULT_SETTINGS);
    const [draft, setDraft] = useState<{ field: NumberField; text: string } | null>(null);
    // 「無制限」のあいだも、直前の方式の欄を無効にして残す
    const [timedType, setTimedType] = useState<Exclude<TimeType, "unlimited">>("byoyomi");
    const [openSheet, setOpenSheet] = useState<"clock" | "details" | null>(null);
    const twoColumns = useMediaQuery(ROOM_FORM_TWO_COLUMNS_QUERY);
    const [sfenInputError, setSfenInputError] = useState<string | null>(null);
    const [submitPhase, setSubmitPhase] = useState<SubmitPhase>("idle");
    const isCreating = submitPhase !== "idle";
    const [error, setError] = useState<string | null>(null);
    const [verification, setVerification] = useState<TurnstileStatus>("pending");
    const [checkboxShown, setCheckboxShown] = useState(false);
    const verificationHintId = useId();
    const didAutofillNameRef = useRef(false);
    const nameInputRef = useRef<HTMLInputElement>(null);
    const [triedWithoutName, setTriedWithoutName] = useState(false);
    const turnstileContainerRef = useRef<HTMLDivElement>(null);
    // 確認を待つあいだに画面を離れたら、確認を打ち切って部屋を作らない
    const submitAbortRef = useRef<AbortController | null>(null);
    const turnstileCheckRef = useRef<TurnstileCheck | null>(null);
    // 送った後に Turnstile が自動でやり直して操作を求めても、その結果は送信に使えないので求めない
    const verificationNeeded = verification === "interactive" && submitPhase !== "sending";

    function set<K extends keyof RoomFormState>(key: K, value: RoomFormState[K]): void {
        // 断られた理由は、設定を変えたあとには当てはまらないかもしれない
        setError(null);
        setDraft(null);
        setSettings((prev) => ({ ...prev, [key]: value }));
    }

    function setNumber(field: NumberField, text: string): void {
        const value = parseNumberField(text);
        if (numberProblem(field, value) === null) {
            set(field, value);
        } else {
            setError(null);
            setDraft({ field, text });
        }
    }

    function setClock(clock: Partial<RoomClockFields> & Pick<RoomClockFields, "timeType">): void {
        setError(null);
        setDraft(null);
        setSettings((prev) => ({ ...prev, ...clock }));
        if (clock.timeType !== "unlimited") setTimedType(clock.timeType);
    }

    function chooseTimeType(timeType: TimeType): void {
        // 時間を決める方式を選んだのに全部 0 で無制限のままにならないよう、よく使う時間を入れる
        const stillUnlimited =
            timeType !== "unlimited" && isUnlimited(roomTimeControl({ ...settings, timeType }));
        const { initialMinutes, byoyomiSeconds, fischerIncrementSeconds } = DEFAULT_SETTINGS;
        setClock({
            timeType,
            ...(stillUnlimited && { initialMinutes, byoyomiSeconds, fischerIncrementSeconds }),
        });
    }

    function openOrCloseSheet(sheet: "clock" | "details", open: boolean): void {
        // 欄ごと消えると blur が出ないので、閉じるときにも打ちかけの数を捨てる
        setDraft(null);
        setOpenSheet(open ? sheet : null);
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

    const draftProblem = draft && numberProblem(draft.field, parseNumberField(draft.text));
    const clockProblem = draft && isClockField(draft.field) ? draftProblem : null;
    const passRightsProblem = draft?.field === "passRightsCount" ? draftProblem : null;
    const aiProblem = clockProblem || passRightsProblem ? null : draftProblem;
    const timeControl = roomTimeControl(settings);
    const untimed = isUnlimited(timeControl);
    const selectedPreset = TIME_PRESETS.find((preset) => matchesTimePreset(settings, preset));

    /** 数の欄に共通の属性。誤りは errorId の文に、正しい間は hintId の文に結ぶ */
    const numberFieldProps = (field: NumberField, errorId: string, hintId: string, unitId = "") => {
        const invalid = draft?.field === field;
        return {
            value: invalid ? draft.text : (settings[field] ?? ""),
            onChange: (event: ChangeEvent<HTMLInputElement>) =>
                setNumber(field, event.target.value),
            onBlur: () => setDraft(null),
            "aria-invalid": invalid,
            "aria-describedby": `${invalid ? errorId : hintId} ${unitId}`.trim(),
        };
    };

    const trimmedName = settings.name.trim();
    const nameMissing = trimmedName === "";
    // 開いた時点では誤りとして見せず、作ろうとしてから赤くする
    const nameRefused = nameMissing && triedWithoutName;
    // "" は SFEN 直接入力の局面がまだ決まっていない印。欄が誤りのあいだも、親には直前の正しい局面が残る。
    // どちらも黙って別の局面で作らず、平手に戻すことをボタンに出す
    const startSfenProblem = onlineStartSfenProblem(settings.startSfen);
    const startSfenHint =
        settings.startSfen === "" || sfenInputError
            ? t("online.create.sfenRequiredHint")
            : startSfenProblem
              ? t("online.create.startPositionRequiredHint")
              : null;
    const submitHint = nameMissing ? t("online.create.nameRequiredHint") : startSfenHint;

    // 直すところがあるあいだは、前に断られた理由より今直すべきことを出す
    const shownError = submitHint ? null : error;

    async function handleSubmit(): Promise<void> {
        if (nameMissing) {
            setTriedWithoutName(true);
            nameInputRef.current?.focus();
            return;
        }
        setSubmitPhase("savingName");
        setError(null);
        if (!session?.authenticated) saveLocalPlayerName(trimmedName);
        const sentSettings = startSfenHint ? { ...settings, startSfen: "startpos" } : settings;
        setSettings(sentSettings);
        const requestBody = buildCreateRoomRequest(sentSettings);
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
                    setError(describeCreateRoomError(res, sentSettings));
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

    const labelClass = "text-sm font-medium text-wafuu-sumi [@media(max-height:600px)]:leading-4";
    const toggleLabelClass = `${labelClass} flex min-h-8 cursor-pointer items-center gap-1.5`;
    const hintClass = "text-xs [word-break:auto-phrase] text-wafuu-sumi-light";
    const fieldLabelClass = "text-sm text-wafuu-sumi";
    const inputClass =
        "flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
    const numberInputClass =
        "h-10 landscape-phone:h-8 rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 aria-[invalid=true]:border-destructive";
    const columnClass =
        "flex min-w-0 flex-col gap-3 [@media(max-height:700px)]:gap-2 [@media(max-height:600px)]:gap-1.5";
    const messageCellClass = "col-start-1 row-start-1";

    const nameField = (
        <div
            className={cn(
                "grid items-center gap-x-3 gap-y-1",
                twoColumns ? "grid-cols-[7rem_minmax(0,1fr)]" : "grid-cols-[auto_minmax(0,1fr)]",
            )}
        >
            <label htmlFor="player-name" className={labelClass}>
                {t("online.create.nameLabel")}
                <span className="text-destructive">*</span>
            </label>
            <input
                ref={nameInputRef}
                id="player-name"
                type="text"
                value={settings.name}
                onChange={(e) => {
                    setTriedWithoutName(false);
                    set("name", e.target.value);
                }}
                placeholder={t("online.create.playerNameLabel")}
                maxLength={20}
                required
                aria-invalid={nameRefused || undefined}
                aria-describedby="player-name-hint"
                className={inputClass}
            />
            <div className={cn("grid", hintClass, twoColumns ? "col-start-2" : "col-span-full")}>
                <MessageSizers messages={[t(NAME_REQUIRED_HINT)]} />
                <p
                    id="player-name-hint"
                    className={cn(messageCellClass, nameRefused && "text-destructive")}
                >
                    {t(trimmedName ? NAME_HINT : NAME_REQUIRED_HINT)}
                </p>
            </div>
        </div>
    );

    const startPositionField = (
        <div
            className={
                twoColumns ? "grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3" : "flex flex-col gap-0.5"
            }
        >
            <span className={cn(labelClass, twoColumns && "flex h-10 items-center")}>
                {t("online.create.startPositionLabel")}
            </span>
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
    );

    const perMoveField =
        timedType === "byoyomi"
            ? {
                  id: "byoyomi-seconds",
                  key: "byoyomiSeconds" as const,
                  label: t("online.create.byoyomiInputLabel"),
                  // 方式のラジオ「秒読み」と名前が重ならないよう、欄の名前だけ「秒読みの秒数」にする
                  name: t("online.create.byoyomiSecondsLabel"),
              }
            : {
                  id: "fischer-increment",
                  key: "fischerIncrementSeconds" as const,
                  label: t("online.create.incrementLabel"),
                  name: undefined,
              };
    const incrementOnlyHint = t("match.advancedSettings.incrementOnlyHelp", {
        seconds: settings.fischerIncrementSeconds,
    });
    const unlimitedByZeroHint = t("match.timeDialog.unlimitedSummary");
    const clockHint =
        settings.timeType === "unlimited"
            ? t("online.create.unlimitedClockHint")
            : untimed
              ? unlimitedByZeroHint
              : settings.timeType === "fischer" && settings.initialMinutes === 0
                ? incrementOnlyHint
                : t(TIME_TYPE_HINTS[settings.timeType]);
    const clockMessageSizers = [
        ...Object.values(TIME_TYPE_HINTS).map((hint) => t(hint)),
        unlimitedByZeroHint,
        incrementOnlyHint,
        ...(["initialMinutes", "byoyomiSeconds", "fischerIncrementSeconds"] as const).flatMap(
            (field) => numberProblem(field, Number.NaN) ?? [],
        ),
    ];
    // 縦に並ぶ 1 列では、欄の左端をそろえる
    const clockFieldClass = twoColumns
        ? "flex items-center gap-2"
        : "col-span-full grid grid-cols-subgrid items-center landscape-phone:flex landscape-phone:gap-2";
    const clockDetails = (
        <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap gap-1.5">
                {TIME_TYPE_OPTIONS.map((option) => (
                    <ChoiceInput
                        key={option.value}
                        type="radio"
                        name="time-type"
                        value={option.value}
                        checked={settings.timeType === option.value}
                        onChange={() => chooseTimeType(option.value)}
                    >
                        {t(option.label)}
                    </ChoiceInput>
                ))}
            </div>
            <div
                className={
                    twoColumns
                        ? "flex flex-wrap items-center gap-x-5 gap-y-1.5"
                        : "grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 landscape-phone:flex landscape-phone:gap-x-5"
                }
            >
                <div className={clockFieldClass}>
                    <label htmlFor="initial-minutes" className={fieldLabelClass}>
                        {t("online.create.mainTimeLabel")}
                    </label>
                    <input
                        id="initial-minutes"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={SPINNER_MAX_INITIAL_MINUTES}
                        step="any"
                        disabled={settings.timeType === "unlimited"}
                        {...numberFieldProps(
                            "initialMinutes",
                            "time-error",
                            "time-hint",
                            "time-initial-unit",
                        )}
                        className={`w-18 ${numberInputClass}`}
                    />
                    <span id="time-initial-unit" className="text-sm text-wafuu-sumi-light">
                        {t("online.create.minuteUnit")}
                    </span>
                </div>
                <div className={clockFieldClass}>
                    <label
                        htmlFor={perMoveField.id}
                        className={cn("grid", twoColumns && "justify-items-end", fieldLabelClass)}
                    >
                        {/* 方式を替えても欄を動かさないよう、長いほうの幅を取る */}
                        <MessageSizers
                            messages={[
                                t("online.create.byoyomiInputLabel"),
                                t("online.create.incrementLabel"),
                            ]}
                        />
                        <span className={messageCellClass}>{perMoveField.label}</span>
                    </label>
                    <input
                        id={perMoveField.id}
                        aria-label={perMoveField.name}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={SPINNER_MAX_PER_MOVE_SECONDS}
                        step="any"
                        disabled={settings.timeType === "unlimited"}
                        {...numberFieldProps(
                            perMoveField.key,
                            "time-error",
                            "time-hint",
                            "time-per-move-unit",
                        )}
                        className={`w-18 ${numberInputClass}`}
                    />
                    <span id="time-per-move-unit" className="text-sm text-wafuu-sumi-light">
                        {t("online.create.secondUnit")}
                    </span>
                </div>
            </div>
            <div className="grid text-xs">
                <MessageSizers messages={clockMessageSizers} />
                <p
                    id="time-hint"
                    className={
                        clockProblem ? "sr-only" : cn(messageCellClass, "text-wafuu-sumi-light")
                    }
                >
                    {clockHint}
                </p>
                <p
                    id="time-error"
                    aria-live="polite"
                    className={cn(messageCellClass, "text-destructive")}
                >
                    {clockProblem}
                </p>
            </div>
        </div>
    );

    const customClockText = formatRoomTimeControl(timeControl, untimed);
    const clockCardClass = (selected: boolean) =>
        cn(
            choiceButtonVariants({ size: "card", selected }),
            "grid min-h-12 [@media(max-height:600px)]:min-h-11 w-full items-center px-1.5 py-1 text-center text-sm leading-tight wrap-break-word break-keep",
            // 英語の「10 min + 30 sec byoyomi」を、3 つ並ぶ幅でも 2 行に収める
            !twoColumns && "[&:lang(en)]:text-xs",
        );
    const clockSheet = (
        <BottomSheet
            open={openSheet === "clock"}
            onOpenChange={(open) => openOrCloseSheet("clock", open)}
            title={t("online.create.clockLabel")}
            trigger={
                <button
                    type="button"
                    aria-label={
                        selectedPreset
                            ? undefined
                            : `${t("online.create.customClockButton")}: ${customClockText}`
                    }
                    className={cn(
                        clockCardClass(!selectedPreset),
                        "col-span-2 focus-visible:focus-ring",
                    )}
                >
                    {selectedPreset ? t("online.create.customClockButton") : customClockText}
                </button>
            }
        >
            <fieldset aria-label={t("online.create.clockLabel")} className="min-w-0">
                {clockDetails}
            </fieldset>
        </BottomSheet>
    );
    const clockPresets = (
        <div className={cn("grid gap-1.5", twoColumns ? "grid-cols-4" : "grid-cols-3")}>
            {TIME_PRESETS.map((preset) => {
                const { key, ...clock } = preset;
                const checked = selectedPreset?.key === key;
                const text = formatRoomTimeControl(
                    roomTimeControl({ ...DEFAULT_SETTINGS, ...clock }),
                    clock.timeType === "unlimited",
                );
                return (
                    <label key={key} className="relative flex min-w-0">
                        <input
                            type="radio"
                            name="clock-preset"
                            checked={checked}
                            className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
                            onChange={() => setClock(clock)}
                        />
                        <span
                            className={cn(
                                clockCardClass(checked),
                                "peer-focus-visible:focus-ring peer-disabled:opacity-50",
                            )}
                        >
                            <MessageSizers messages={[text]} className="font-semibold" />
                            <span className={messageCellClass}>{text}</span>
                        </span>
                    </label>
                );
            })}
            {!twoColumns && clockSheet}
        </div>
    );

    const passRightsField = (
        <div className="flex flex-col gap-1.5">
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
                        {...numberFieldProps(
                            "passRightsCount",
                            "pass-rights-hint",
                            "pass-rights-hint",
                        )}
                        className={`w-16 ${numberInputClass}`}
                    />
                    <span className="text-sm text-wafuu-sumi-light">
                        {t("online.create.countUnit")}
                    </span>
                </div>
            </div>
            <div className="grid text-xs">
                <MessageSizers
                    messages={[
                        passRightsHint,
                        t("online.create.passRightsError", { maximum: MAX_PASS_RIGHTS }),
                    ]}
                />
                <p
                    id="pass-rights-hint"
                    aria-live="polite"
                    className={cn(
                        messageCellClass,
                        passRightsProblem ? "text-destructive" : "text-wafuu-sumi-light",
                    )}
                >
                    {passRightsProblem ?? passRightsHint}
                </p>
            </div>
        </div>
    );

    const takebackField = (
        <div className="flex flex-col gap-0.5">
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
    );

    const aiSupportField = (
        <div className="flex flex-col gap-0.5">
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
            {/* 説明と欄の誤りを同じ枠で入れ替え、下の欄を動かさない。隠した説明も、結んだ欄の読み上げ用に残す */}
            <div aria-live="polite" className="min-h-8 text-xs">
                <p
                    id="ai-support-description"
                    className={aiProblem ? "sr-only" : "text-wafuu-sumi-light"}
                >
                    {t("online.create.supportDescription")}
                </p>
                <p id="ai-support-hint" className={aiProblem ? "sr-only" : "text-wafuu-sumi-light"}>
                    {aiSupportHint}
                </p>
                {aiProblem && (
                    <p id="ai-support-error" className="text-destructive">
                        {aiProblem}
                    </p>
                )}
            </div>
            {/* 子の設定は使わないときも出したまま無効にし、切り替えで下の欄を動かさない。
                枠では囲まず、左の線と字下げでチェックボックスの下に入っていることを示す */}
            <fieldset
                disabled={!settings.aiSupportEnabled}
                aria-label={t("online.create.supportSettingsLabel")}
                className={cn(
                    "group mt-1.5 flex flex-col gap-1.5 border-l-2 border-border",
                    twoColumns ? "ml-1.5 pl-4" : "ml-1 pl-3 max-[374px]:ml-0 max-[374px]:pl-2",
                )}
            >
                {(
                    [
                        [
                            t("online.create.senteSupportLabel"),
                            t("common.senteLabel"),
                            "aiBMode",
                            "aiBLimitCount",
                        ],
                        [
                            t("online.create.goteSupportLabel"),
                            t("common.goteLabel"),
                            "aiWMode",
                            "aiWLimitCount",
                        ],
                    ] as const
                ).map(([label, shortLabel, modeKey, countKey]) => {
                    const name = t("online.create.supportCountLabel", { side: label });
                    const limited = settings[modeKey] === "limited";
                    return (
                        <fieldset
                            key={modeKey}
                            aria-label={name}
                            className="flex flex-wrap items-center gap-1.5 max-[374px]:gap-1"
                        >
                            <span
                                aria-hidden="true"
                                className={cn(
                                    "shrink-0 text-sm text-wafuu-sumi group-disabled:opacity-50",
                                    twoColumns ? "w-20" : "w-10 max-[374px]:w-9",
                                )}
                            >
                                {twoColumns ? label : shortLabel}
                            </span>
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
                                aria-hidden={!limited || undefined}
                                className={cn(
                                    "flex items-center gap-1 group-disabled:opacity-50",
                                    !limited && "invisible",
                                )}
                            >
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    max={SPINNER_MAX_AI_LIMIT_COUNT}
                                    aria-label={name}
                                    {...numberFieldProps(
                                        countKey,
                                        "ai-support-error",
                                        "ai-support-hint",
                                    )}
                                    className={cn(
                                        numberInputClass,
                                        "disabled:opacity-100",
                                        twoColumns
                                            ? "w-16"
                                            : "w-12 px-2 max-[374px]:w-10 max-[374px]:px-1.5",
                                    )}
                                />
                                <span className="text-sm text-wafuu-sumi-light max-[339px]:sr-only">
                                    {t("online.create.countUnit")}
                                </span>
                            </div>
                        </fieldset>
                    );
                })}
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
                        {...numberFieldProps(
                            "aiSearchSeconds",
                            "ai-support-error",
                            "ai-support-hint",
                            "ai-search-time-unit",
                        )}
                        className={`w-16 ${numberInputClass} disabled:opacity-100`}
                    />
                    <span id="ai-search-time-unit" className="text-sm text-wafuu-sumi-light">
                        {t("online.create.secondUnit")}
                    </span>
                </div>
            </fieldset>
        </div>
    );

    const detailsTitle = t("match.playLayout.advancedSettingsButton");
    const requestSettings = buildCreateRoomRequest(settings).settings;
    const detailsSummary = [
        requestSettings.passRights
            ? passRightsText(requestSettings.passRights)
            : t("online.room.passRightsOffLabel"),
        settings.takeback ? t("online.room.takebacksOnLabel") : t("online.room.takebacksOffLabel"),
        requestSettings.aiSupport
            ? t("online.create.aiOnShortLabel")
            : t("online.create.noAiShortLabel"),
    ];
    const detailsEntry = (
        <BottomSheet
            open={openSheet === "details"}
            onOpenChange={(open) => openOrCloseSheet("details", open)}
            title={detailsTitle}
            trigger={
                <button
                    type="button"
                    aria-labelledby="room-details-title"
                    aria-describedby="room-details-summary"
                    className="grid h-12 w-full grid-cols-[auto_minmax(0,1fr)] [@media(max-height:700px)]:h-11 items-center gap-3 rounded-md border border-border bg-background px-3 text-left hover:bg-wafuu-washi-warm focus-visible:focus-ring"
                >
                    <span id="room-details-title" className="text-sm font-medium text-wafuu-sumi">
                        {detailsTitle}
                    </span>
                    <span id="room-details-summary" className="text-xs text-wafuu-sumi-light">
                        <SeparatedItems items={detailsSummary} />
                    </span>
                </button>
            }
        >
            <div className="grid gap-x-6 gap-y-3 [@media(max-height:700px)]:-my-2 [@media(max-height:700px)]:gap-y-2 landscape-phone:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <div className="flex min-w-0 flex-col gap-3 [@media(max-height:700px)]:gap-2">
                    {passRightsField}
                    {takebackField}
                </div>
                {aiSupportField}
            </div>
        </BottomSheet>
    );

    const clockLegend = (
        <legend className={`${labelClass} mb-1.5`}>{t("online.create.clockLabel")}</legend>
    );

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    {
                        label: t("seo.feature.online.label"),
                        to: "/online",
                        yieldsWhenNarrow: true,
                    },
                    { label: t("online.create.heading") },
                ]}
                right={<HeaderNav />}
            />
            {/* 41px は上の帯（PageHeader）の高さ。下の帯を、中身が短くても画面の下端に置く */}
            <PageContainer
                width={twoColumns ? "wide" : "form"}
                className="min-h-[calc(100svh-41px)] gap-3 pt-3 pb-0 [@media(max-height:700px)]:gap-2 [@media(max-height:700px)]:pt-2 [@media(max-height:600px)]:gap-1.5 [@media(max-height:600px)]:pt-1 landscape-phone:max-w-[960px]"
            >
                {/* 横向きでブラウザのバーが高さを取る画面だけは、入力欄に場所を譲り、表題は上の帯に任せる */}
                <PageHeading
                    title={t("online.create.heading")}
                    description={t("online.create.description")}
                    className={
                        twoColumns
                            ? "flex-row items-baseline gap-4"
                            : "gap-1 [@media(max-height:600px)]:[&>h1]:text-lg [@media(max-height:600px)]:[&>h1]:leading-6 [@media(max-height:600px)]:[&>p]:hidden [@media(max-height:340px)]:sr-only"
                    }
                />

                {/* 確認や応答を待つ間に変えた設定は送られないので、送り終えるまで設定を触れなくする。
                    disabled だと全体が薄くなって止まったように見えるので inert にする */}
                <fieldset
                    inert={isCreating}
                    className={cn(
                        "min-w-0",
                        twoColumns
                            ? "grid grid-cols-2 gap-x-10"
                            : "flex flex-col gap-3 landscape-phone:grid landscape-phone:grid-cols-2 landscape-phone:gap-x-6 [@media(max-height:700px)]:gap-y-2 [@media(max-height:600px)]:gap-y-1.5",
                    )}
                >
                    <div className={columnClass}>
                        {nameField}
                        <fieldset className="min-w-0">
                            {clockLegend}
                            {twoColumns ? (
                                <div className="flex flex-col gap-1.5">
                                    {clockPresets}
                                    {clockDetails}
                                </div>
                            ) : (
                                clockPresets
                            )}
                        </fieldset>
                        {/* 選ぶ局面と入力の誤りで高さが変わるので、列の最後に置く */}
                        {twoColumns && startPositionField}
                    </div>
                    <div className={columnClass}>
                        {twoColumns ? (
                            <>
                                {passRightsField}
                                {takebackField}
                                {aiSupportField}
                            </>
                        ) : (
                            <>
                                {detailsEntry}
                                {startPositionField}
                            </>
                        )}
                    </div>
                </fieldset>

                <div
                    className={cn(
                        "sticky bottom-0 z-10 -mx-4 mt-auto flex border-t border-border bg-background px-4 pb-[env(safe-area-inset-bottom)]",
                        twoColumns ? "flex-row-reverse justify-between gap-6" : "flex-col",
                    )}
                >
                    {/* チェックが要ると判定されたときだけ Turnstile が枠を出す。1 列では出るとボタンの上へ帯が伸び、
                        2 列では初めから横に場所を取るので、どちらもボタンは動かない */}
                    <div
                        ref={turnstileContainerRef}
                        className={cn(
                            twoColumns
                                ? turnstileSiteKey() && "my-2 h-[65px] w-[300px] shrink-0"
                                : checkboxShown && "mt-2 min-h-[65px]",
                        )}
                    />
                    <div className="flex min-w-0 items-end gap-3 self-stretch py-2.5 [@media(max-height:700px)]:py-2 [@media(max-height:600px)]:py-1.5">
                        <button
                            type="button"
                            onClick={() => void handleSubmit()}
                            // 名前が空なら、確認より先に名前を入れてもらう
                            disabled={isCreating || (verificationNeeded && !nameMissing)}
                            aria-busy={isCreating}
                            aria-describedby={
                                submitHint
                                    ? submitHintId
                                    : verificationNeeded
                                      ? verificationHintId
                                      : undefined
                            }
                            className={cn(
                                "shrink-0 rounded-md bg-primary px-3 py-3 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                                twoColumns && "self-center",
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
                                        {(label === CREATING_LABEL ||
                                            label === VERIFYING_LABEL) && (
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
                                        submitPhase === "verifying" ||
                                            (isCreating && verificationNeeded)
                                            ? VERIFYING_LABEL
                                            : isCreating
                                              ? CREATING_LABEL
                                              : startSfenHint
                                                ? RESET_AND_CREATE_LABEL
                                                : CREATE_LABEL,
                                    )}
                                </span>
                            </span>
                        </button>
                        <div className="flex min-h-11 min-w-0 flex-col justify-center self-center">
                            <p
                                id={submitHintId}
                                role={shownError ? "alert" : undefined}
                                aria-live={shownError ? undefined : "polite"}
                                className={cn(
                                    "min-h-4 text-balance text-xs [word-break:auto-phrase]",
                                    shownError
                                        ? "text-destructive sm:text-sm"
                                        : "text-wafuu-sumi-light",
                                    !shownError &&
                                        !submitHint &&
                                        (verificationNeeded ? "sr-only" : "invisible"),
                                )}
                            >
                                {shownError ?? submitHint}
                            </p>
                            {verificationNeeded && !submitHint && (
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
