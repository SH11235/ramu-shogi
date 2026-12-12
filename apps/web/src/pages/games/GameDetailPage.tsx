import type {
    GameRecordDetail,
    GameRecordVisibility,
    UpdateGameVisibilityResponse,
} from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, sentenceSeparator, t } from "@shogi/i18n";
import { exportGameRecordKif, savedMoveElapsedMs } from "@shogi/ui/components/online-game-state";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { OpenStudyButton } from "../../components/OpenStudyButton";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { Section } from "../../components/Section";
import { StatusBanner } from "../../components/StatusBanner";
import { parseApiError } from "../../hooks/useAuthSession";
import { canOpenGameRecordAsStudy, openStudyFromGameRecord } from "../../lib/studyEntry";
import {
    formatGameDate,
    formatGameResult,
    SOURCE_LABELS,
    VISIBILITY_LABELS,
} from "./gameResultUtils";

function buildPublicUrl(publicId: string): string {
    return `${window.location.origin}/public/games/${publicId}`;
}

const routeApi = getRouteApi("/games/$gameId");

const VISIBILITY_OPTIONS: readonly {
    value: GameRecordVisibility;
    label: SimpleMessageId;
}[] = [
    {
        value: "private",
        label: VISIBILITY_LABELS.private,
    },
    {
        value: "unlisted",
        label: VISIBILITY_LABELS.unlisted,
    },
    {
        value: "public",
        label: VISIBILITY_LABELS.public,
    },
];

const VISIBILITY_DESCRIPTIONS: Record<GameRecordVisibility, SimpleMessageId> = {
    private: "games.detail.privateDescription",
    unlisted: "games.detail.unlistedDescription",
    public: "games.detail.publicDescription",
};

/**
 * サーバーは盤を持たず kifuText に USI を並べるだけなので、対局ルームの棋譜は開始局面と指し手から
 * KIF を作る。作り終えるまでは null、作れなければ kifuText
 */
function useGameRecordKif(game: GameRecordDetail): string | null {
    const [generated, setGenerated] = useState<{ id: string; kif: string | null } | null>(null);
    const { id, source, initialSfen, moves, result, participants, startedAt, finishedAt } = game;
    const moveElapsedMs = savedMoveElapsedMs(game.metadata);

    useEffect(() => {
        if (source !== "online_room") return;
        const nameOf = (seat: "b" | "w") =>
            participants.find((p) => p.seat === seat)?.displayNameSnapshot ?? "";
        let cancelled = false;
        void exportGameRecordKif(
            { initialSfen, moves, result, moveElapsedMs, startedAt, finishedAt },
            { b: nameOf("b"), w: nameOf("w") },
        ).then((kif) => {
            if (!cancelled) setGenerated({ id, kif });
        });
        return () => {
            cancelled = true;
        };
    }, [
        id,
        source,
        initialSfen,
        moves,
        result,
        participants,
        moveElapsedMs,
        startedAt,
        finishedAt,
    ]);

    if (source !== "online_room") return game.kifuText;
    if (generated?.id !== id) return null;
    return generated.kif ?? game.kifuText;
}

const recordActionClassName =
    "inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-input px-3 py-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 disabled:opacity-50";

type CopyOutcome = { target: "link" | "kif"; succeeded: boolean };

const COPY_FEEDBACK: Record<
    CopyOutcome["target"],
    { success: SimpleMessageId; error: SimpleMessageId }
> = {
    link: { success: "common.shareLinkCopied", error: "common.shareLinkCopyError" },
    kif: { success: "games.detail.kifCopied", error: "games.detail.kifCopyError" },
};

function CopyFeedback({ outcome }: { outcome: CopyOutcome | null }): ReactElement | null {
    if (!outcome) return null;
    return (
        <p
            role={outcome.succeeded ? "status" : "alert"}
            className={cn(
                "min-w-0 text-right text-xs",
                outcome.succeeded ? "text-status-success" : "text-destructive",
            )}
        >
            {t(COPY_FEEDBACK[outcome.target][outcome.succeeded ? "success" : "error"])}
        </p>
    );
}

export default function GameDetailPage(): ReactElement {
    const loaderGame = routeApi.useLoaderData() as GameRecordDetail;
    const [game, setGame] = useState(loaderGame);
    const [isUpdatingVisibility, setIsUpdatingVisibility] = useState(false);
    const [status, setStatus] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [copyOutcome, setCopyOutcome] = useState<CopyOutcome | null>(null);
    const copyAttempt = useRef(0);

    useEffect(() => {
        if (!copyOutcome) return;
        const timer = window.setTimeout(() => setCopyOutcome(null), 5000);
        return () => window.clearTimeout(timer);
    }, [copyOutcome]);

    const kifText = useGameRecordKif(game);
    const visibilityDescription = VISIBILITY_DESCRIPTIONS[game.visibility];

    const publicUrl =
        game.publicId && game.visibility !== "private" ? buildPublicUrl(game.publicId) : null;

    async function copyRecordText(target: CopyOutcome["target"], text: string): Promise<void> {
        const attempt = ++copyAttempt.current;
        setCopyOutcome(null);
        try {
            await navigator.clipboard.writeText(text);
            if (copyAttempt.current === attempt) setCopyOutcome({ target, succeeded: true });
        } catch {
            if (copyAttempt.current === attempt) setCopyOutcome({ target, succeeded: false });
        }
    }

    async function handleUpdateVisibility(visibility: GameRecordVisibility): Promise<void> {
        if (isUpdatingVisibility) return;

        copyAttempt.current++;
        setCopyOutcome(null);
        setIsUpdatingVisibility(true);
        setStatus(null);
        setError(null);

        try {
            const response = await fetch(`/api/games/${game.id}/visibility`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                },
                credentials: "same-origin",
                body: JSON.stringify({ visibility }),
            });
            if (!response.ok) {
                setError(await parseApiError(response));
                return;
            }
            const payload = (await response.json()) as UpdateGameVisibilityResponse;
            setGame((prev) => ({ ...prev, ...payload.game }));
            setStatus(t("games.detail.visibilitySaved"));
        } catch {
            setError(t("games.detail.visibilityError"));
        } finally {
            setIsUpdatingVisibility(false);
        }
    }

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.record.games.label"), to: "/games" },
                    { label: t("games.detail.breadcrumbLabel") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer>
                {status && <StatusBanner variant="success">{status}</StatusBanner>}

                {error && <StatusBanner variant="error">{error}</StatusBanner>}

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">
                        <h1 className={PAGE_TITLE_CLASS}>
                            {game.participants
                                .map((participant) => participant.displayNameSnapshot)
                                .join(" vs ")}
                        </h1>
                        <p className="text-sm text-wafuu-sumi-light">{formatGameResult(game)}</p>
                        <p className="flex flex-wrap gap-x-3 text-xs text-wafuu-sumi-light">
                            <span>
                                {t("games.detail.startedAt", {
                                    date: formatGameDate(game.startedAt),
                                })}
                            </span>
                            <span>
                                {t("games.detail.finishedAt", {
                                    date: formatGameDate(game.finishedAt),
                                })}
                            </span>
                            <span>{t(SOURCE_LABELS[game.source])}</span>
                        </p>
                    </div>
                    {/* 盤で見直す入口。研究ノートにできない棋譜（パスが多すぎるなど）では出さない。 */}
                    {canOpenGameRecordAsStudy(game) && (
                        <OpenStudyButton open={() => openStudyFromGameRecord(game)} />
                    )}
                </div>

                <Section title={t("games.detail.visibilitySectionLabel")}>
                    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                        <legend className="sr-only">{t("games.detail.visibilityLabel")}</legend>
                        <div className="flex flex-wrap gap-2">
                            {VISIBILITY_OPTIONS.map(({ value, label }) => (
                                <button
                                    key={value}
                                    type="button"
                                    aria-pressed={game.visibility === value}
                                    onClick={() => void handleUpdateVisibility(value)}
                                    disabled={isUpdatingVisibility || game.visibility === value}
                                    className={cn(
                                        "inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium transition-colors disabled:pointer-events-none",
                                        game.visibility === value
                                            ? "border-wafuu-sumi bg-wafuu-washi-warm text-wafuu-sumi"
                                            : "border-input bg-background text-wafuu-sumi hover:bg-muted/50 disabled:opacity-50",
                                    )}
                                >
                                    {t(label)}
                                </button>
                            ))}
                        </div>
                        <p className="text-xs text-wafuu-sumi-light">
                            {visibilityDescription && t(visibilityDescription)}
                            {visibilityDescription && sentenceSeparator()}
                            {t("games.detail.sharingRequiresVerifiedEmail")}
                        </p>
                    </fieldset>
                </Section>

                {publicUrl && game.publicId && (
                    <Section>
                        <div className="mb-1 flex items-center justify-between gap-2">
                            <h2 className={`${SECTION_TITLE_CLASS} shrink-0`}>
                                {t("games.detail.shareLinkLabel")}
                            </h2>
                            <CopyFeedback
                                outcome={copyOutcome?.target === "link" ? copyOutcome : null}
                            />
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate select-all rounded-md bg-wafuu-washi-warm px-3 py-2 text-sm text-wafuu-sumi">
                                {publicUrl}
                            </span>
                            <button
                                type="button"
                                aria-label={t("games.detail.copyShareLinkButton")}
                                onClick={() => void copyRecordText("link", publicUrl)}
                                className={recordActionClassName}
                            >
                                {t("common.copyButton")}
                            </button>
                            <Link
                                to="/public/games/$publicId"
                                params={{ publicId: game.publicId }}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={recordActionClassName}
                            >
                                {t("games.detail.openShareLinkButton")}
                            </Link>
                        </div>
                    </Section>
                )}

                <Section>
                    <div className="flex items-center justify-between gap-3">
                        {/* ボタンと横に並べて中央で揃えるので、下の余白を外す。 */}
                        <h2 className={`${SECTION_TITLE_CLASS} shrink-0`}>
                            {t("games.detail.kifLabel")}
                        </h2>
                        <CopyFeedback
                            outcome={copyOutcome?.target === "kif" ? copyOutcome : null}
                        />
                        <button
                            type="button"
                            disabled={kifText === null}
                            aria-label={t("match.kifCopy.copyButton")}
                            onClick={() => {
                                if (kifText !== null) void copyRecordText("kif", kifText);
                            }}
                            className={recordActionClassName}
                        >
                            {t("common.copyButton")}
                        </button>
                    </div>
                    <pre className="overflow-x-auto rounded-md bg-wafuu-washi-warm p-4 text-xs text-wafuu-sumi">
                        {kifText ?? t("games.detail.generatingKifMessage")}
                    </pre>
                </Section>
            </PageContainer>
        </>
    );
}
