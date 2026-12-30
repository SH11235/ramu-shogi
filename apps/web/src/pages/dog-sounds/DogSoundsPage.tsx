import { formatNumber, type SimpleMessageId, t } from "@shogi/i18n";
/**
 * 犬の鳴き声の素材の一覧（導線は置かない。URL を知っている人だけが開く）。
 * 音声は ▶ を押した声だけを読み込む。採用中の声は、アプリの割り当て（dogClipUsages）から色で示す。
 */

import { cn } from "@shogi/design-system";
import { type DogClipUsage, dogClipUsages } from "@shogi/ui/hooks/dogSound";
import type { KeyboardEvent, ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import catalog from "./dogSoundCatalog.json";

interface DogSound {
    id: string;
    /** 元の録音の番号 */
    recording: number;
    startSec: number;
    durationMs: number;
    /** 聞こえ方（聴いて付けたラベル） */
    voiceId: SimpleMessageId;
    noteId?: SimpleMessageId;
}

const SOUNDS = catalog as DogSound[];
const RECORDINGS = [...new Set(SOUNDS.map((sound) => sound.recording))];
const BASE_URL = `${import.meta.env.BASE_URL}sounds/dog/catalog/`;

const USAGE_LABEL: Record<DogClipUsage, SimpleMessageId> = {
    move: "dogSounds.page.normalMoveLabel",
    capture: "dogSounds.page.captureLabel",
    check: "dogSounds.page.checkLabel",
    promote: "dogSounds.page.promotionLabel",
    losing: "dogSounds.page.losingLabel",
    end: "dogSounds.page.gameOverLabel",
};
// 枠線とバッジの色。行の線は最初の使い道の色にする
const USAGE_COLOR: Record<DogClipUsage, { border: string; chip: string }> = {
    move: { border: "border-l-wafuu-kincha", chip: "bg-wafuu-kincha text-wafuu-shu-fg" },
    capture: { border: "border-l-wafuu-kin", chip: "bg-wafuu-kin text-wafuu-sumi" },
    check: { border: "border-l-wafuu-shu", chip: "bg-wafuu-shu text-wafuu-shu-fg" },
    promote: { border: "border-l-wafuu-sumi", chip: "bg-wafuu-sumi text-background" },
    losing: { border: "border-l-wafuu-ai", chip: "bg-wafuu-ai text-wafuu-ai-fg" },
    end: { border: "border-l-wafuu-shu-light", chip: "bg-wafuu-shu-light text-wafuu-shu-fg" },
};
const USAGE_ORDER: DogClipUsage[] = ["move", "capture", "check", "promote", "end", "losing"];

// Safari の版によっては Ogg Opus を鳴らせないので、そのときは AAC を使う
function canPlayOpus(): boolean {
    return (
        typeof Audio !== "undefined" && new Audio().canPlayType('audio/ogg; codecs="opus"') !== ""
    );
}

function formatClipDetails(sound: DogSound): string {
    const details = {
        soundId: sound.id,
        start: formatNumber(sound.startSec, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
        }),
        duration: sound.durationMs,
    };
    return sound.noteId
        ? t("dogSounds.page.clipDetailsWithNote", { ...details, note: t(sound.noteId) })
        : t("dogSounds.page.clipDetails", details);
}

function UsageChip({ usage }: { usage: DogClipUsage }): ReactElement {
    return (
        <span
            className={cn(
                "inline-flex shrink-0 whitespace-nowrap rounded-full px-2 text-xs font-semibold leading-5",
                USAGE_COLOR[usage].chip,
            )}
        >
            {t(USAGE_LABEL[usage])}
        </span>
    );
}

export default function DogSoundsPage(): ReactElement {
    const usages = dogClipUsages();
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [failedSound, setFailedSound] = useState<string | null>(null);
    const [playing, setPlaying] = useState<string | null>(null);
    const [recording, setRecording] = useState(RECORDINGS[0]);
    const sounds = SOUNDS.filter((sound) => sound.recording === recording);
    const listRef = useRef<HTMLDivElement>(null);
    useEffect(
        () => () => {
            audioRef.current?.pause();
            audioRef.current = null;
        },
        [],
    );

    const stopShowing = (id: string) => setPlaying((current) => (current === id ? null : current));
    const start = (id: string, ext: "opus" | "m4a") => {
        audioRef.current?.pause();
        const audio = new Audio(`${BASE_URL}${id}.${ext}`);
        audioRef.current = audio;
        audio.onended = () => {
            if (audioRef.current === audio) stopShowing(id);
        };
        audio.play().catch((error: unknown) => {
            // 別の声に切り替えて止めたとき（AbortError）は、その声を鳴らしていないので何もしない。
            // 「鳴らせる」と答えても Opus を再生できない環境があるので、一度だけ AAC で鳴らし直す。
            if (
                audioRef.current !== audio ||
                (error instanceof DOMException && error.name === "AbortError")
            )
                return;
            if (ext === "opus") {
                start(id, "m4a");
            } else {
                stopShowing(id);
                setFailedSound(id);
            }
        });
    };
    const play = (id: string) => {
        setFailedSound(null);
        setPlaying(id);
        start(id, canPlayOpus() ? "opus" : "m4a");
    };

    const selectRecording = (next: number) => {
        audioRef.current?.pause();
        audioRef.current = null;
        setPlaying(null);
        setFailedSound(null);
        setRecording(next);
        listRef.current?.scrollTo({ top: 0 });
    };
    const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const index = RECORDINGS.indexOf(recording) + step + RECORDINGS.length;
        const next = RECORDINGS[index % RECORDINGS.length];
        selectRecording(next);
        document.getElementById(`dog-sounds-tab-${next}`)?.focus();
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("dogSounds.page.heading"), hideOnMobile: true },
                ]}
                right={<HeaderNav />}
            />
            {/* どの大きさでも一覧の欄だけを送り、見出しと録音の切り替えは画面に残す */}
            <PageContainer
                width="wide"
                className="h-[calc(100dvh-41px)] gap-3 overflow-hidden pt-4 pb-0 landscape-phone:gap-1 landscape-phone:pt-2"
            >
                <PageHeading
                    title={t("dogSounds.page.heading")}
                    description={t("dogSounds.page.description", { count: SOUNDS.length })}
                    className="gap-1"
                />
                <ul
                    aria-label={t("dogSounds.page.legendLabel")}
                    className="flex flex-wrap gap-x-2 gap-y-1"
                >
                    {USAGE_ORDER.map((usage) => (
                        <li key={usage} className="flex">
                            <UsageChip usage={usage} />
                        </li>
                    ))}
                </ul>
                {/* 番号の前に「録音」を 1 度だけ書き、どの言語でも狭い幅で切れないようにする */}
                <div className="flex shrink-0 items-center gap-2">
                    <span
                        id="dog-sounds-tablist-label"
                        className="text-sm font-medium whitespace-nowrap text-wafuu-sumi"
                    >
                        {t("dogSounds.page.recordingsLabel")}
                    </span>
                    <div
                        role="tablist"
                        aria-labelledby="dog-sounds-tablist-label"
                        className="grid flex-1 grid-cols-4 gap-1 rounded-lg border border-border bg-wafuu-washi-warm p-1 sm:max-w-sm"
                    >
                        {RECORDINGS.map((item) => (
                            <button
                                key={item}
                                id={`dog-sounds-tab-${item}`}
                                type="button"
                                role="tab"
                                aria-selected={recording === item}
                                aria-controls="dog-sounds-tabpanel"
                                aria-label={t("dogSounds.page.recordingHeading", {
                                    recording: item,
                                })}
                                tabIndex={recording === item ? 0 : -1}
                                onClick={() => selectRecording(item)}
                                onKeyDown={handleTabKeyDown}
                                className={cn(
                                    "h-9 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:portrait:h-10",
                                    recording === item
                                        ? "bg-card text-wafuu-shu shadow-sm"
                                        : "text-wafuu-sumi-light hover:text-wafuu-sumi",
                                )}
                            >
                                {formatNumber(item)}
                            </button>
                        ))}
                    </div>
                </div>
                <div
                    ref={listRef}
                    id="dog-sounds-tabpanel"
                    role="tabpanel"
                    aria-labelledby={`dog-sounds-tab-${recording}`}
                    className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4"
                >
                    <ul
                        className={cn(
                            "grid gap-x-4 border-t border-border sm:grid-cols-2",
                            // 2 列で 1 画面に入らない数の録音だけ、列を増やす
                            sounds.length > 16 && "lg:grid-cols-4",
                        )}
                    >
                        {sounds.map((sound) => {
                            const used = usages.get(sound.id) ?? [];
                            const first = used[0];
                            return (
                                <li
                                    key={sound.id}
                                    data-sound={sound.id}
                                    className={cn(
                                        "flex min-h-11 items-center gap-2 border-b border-l-4 border-b-border py-1 pl-2",
                                        first ? USAGE_COLOR[first].border : "border-l-transparent",
                                    )}
                                >
                                    <button
                                        type="button"
                                        onClick={() => play(sound.id)}
                                        aria-label={t("dogSounds.page.playButton", {
                                            soundId: sound.id,
                                        })}
                                        aria-describedby={
                                            failedSound === sound.id ? "dog-sound-error" : undefined
                                        }
                                        className={cn(
                                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-10 pointer-coarse:w-10",
                                            playing === sound.id &&
                                                "border-wafuu-shu text-wafuu-shu",
                                        )}
                                    >
                                        <span aria-hidden>▶</span>
                                    </button>
                                    <div className="relative flex min-w-0 flex-1 flex-col">
                                        <div className="flex flex-wrap items-center gap-x-1 text-sm leading-5">
                                            <span className="font-medium text-wafuu-sumi">
                                                {t(sound.voiceId)}
                                            </span>
                                            {used.map((usage) => (
                                                <UsageChip key={usage} usage={usage} />
                                            ))}
                                        </div>
                                        <span className="text-xs text-wafuu-sumi-light tabular-nums">
                                            {formatClipDetails(sound)}
                                        </span>
                                        {/* 行の高さを変えずに、声の名前と時刻の上へ重ねる */}
                                        {failedSound === sound.id && (
                                            <span
                                                id="dog-sound-error"
                                                role="status"
                                                className="absolute inset-0 flex items-center bg-background text-xs text-destructive"
                                            >
                                                {t("dogSounds.page.playbackError")}
                                            </span>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            </PageContainer>
        </>
    );
}
