import type {
    GameRecordDetail,
    GameRecordVisibility,
    UpdateGameVisibilityResponse,
} from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, sentenceSeparator, t } from "@shogi/i18n";
import { exportGameRecordKif, savedMoveElapsedMs } from "@shogi/ui/components/online-game-state";
import { Button } from "@shogi/ui/primitives/button";
import { getRouteApi, Link } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { OpenStudyButton } from "../../components/OpenStudyButton";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { Section } from "../../components/Section";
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

type CopyOutcome = { target: "link" | "kif"; succeeded: boolean };

const COPY_FEEDBACK: Record<
    CopyOutcome["target"],
    { success: SimpleMessageId; error: SimpleMessageId }
> = {
    link: { success: "common.shareLinkCopied", error: "common.shareLinkCopyError" },
    kif: { success: "games.detail.kifCopied", error: "games.detail.kifCopyError" },
};

/** 操作の結果。見出しの行の右に出し、下の操作を動かさない。 */
function Feedback({ children, succeeded }: { children: string; succeeded: boolean }): ReactElement {
    return (
        <p
            role={succeeded ? "status" : "alert"}
            className={cn(
                "line-clamp-2 min-w-0 text-right text-xs",
                succeeded ? "text-status-success" : "text-destructive",
            )}
            title={children}
        >
            {children}
        </p>
    );
}

function CopyFeedback({ outcome }: { outcome: CopyOutcome | null }): ReactElement | null {
    if (!outcome) return null;
    const { target, succeeded } = outcome;
    return (
        <Feedback succeeded={succeeded}>
            {t(COPY_FEEDBACK[target][succeeded ? "success" : "error"])}
        </Feedback>
    );
}

const HEADING_ROW_CLASS = "flex min-h-8 items-center justify-between gap-3";

export default function GameDetailPage(): ReactElement {
    const loaderGame = routeApi.useLoaderData() as GameRecordDetail;
    const [game, setGame] = useState(loaderGame);
    const [isUpdatingVisibility, setIsUpdatingVisibility] = useState(false);
    const [visibilityOutcome, setVisibilityOutcome] = useState<{
        text: string;
        succeeded: boolean;
    } | null>(null);
    /** 高さの足りない画面で棋譜の本文を開いているか。広い画面ではいつも出す。 */
    const [isKifOpen, setIsKifOpen] = useState(false);
    const [copyOutcome, setCopyOutcome] = useState<CopyOutcome | null>(null);
    const copyAttempt = useRef(0);

    useEffect(() => {
        if (!copyOutcome) return;
        const timer = window.setTimeout(() => setCopyOutcome(null), 5000);
        return () => window.clearTimeout(timer);
    }, [copyOutcome]);

    const kifText = useGameRecordKif(game);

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
        setVisibilityOutcome(null);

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
                setVisibilityOutcome({ text: await parseApiError(response), succeeded: false });
                return;
            }
            const payload = (await response.json()) as UpdateGameVisibilityResponse;
            setGame((prev) => ({ ...prev, ...payload.game }));
            setVisibilityOutcome({ text: t("games.detail.visibilitySaved"), succeeded: true });
        } catch {
            setVisibilityOutcome({ text: t("games.detail.visibilityError"), succeeded: false });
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
            <PageContainer fill className="pb-4">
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

                <div className="relative flex flex-col gap-4 page-fill:contents">
                    <Section className="gap-2 p-4">
                        <div className={HEADING_ROW_CLASS}>
                            <h2 className={cn(SECTION_TITLE_CLASS, "shrink-0")}>
                                {t("games.detail.visibilitySectionLabel")}
                            </h2>
                            {copyOutcome?.target === "link" ? (
                                <CopyFeedback outcome={copyOutcome} />
                            ) : (
                                visibilityOutcome && (
                                    <Feedback succeeded={visibilityOutcome.succeeded}>
                                        {visibilityOutcome.text}
                                    </Feedback>
                                )
                            )}
                        </div>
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
                            {/* 説明の行数は公開範囲で違う。3 つを重ねて一番長いものの高さを取り、選び直しても下を動かさない。 */}
                            <div className="grid text-xs text-wafuu-sumi-light">
                                {VISIBILITY_OPTIONS.map(({ value }) => (
                                    <p
                                        key={value}
                                        className={cn(
                                            "col-start-1 row-start-1",
                                            game.visibility !== value && "invisible",
                                        )}
                                    >
                                        {t(VISIBILITY_DESCRIPTIONS[value])}
                                        {sentenceSeparator()}
                                        {t("games.detail.sharingRequiresVerifiedEmail")}
                                    </p>
                                ))}
                            </div>
                        </fieldset>
                        {/* 公開範囲を変えても下の操作が動かないよう、リンクが無いときも同じ高さを取る。 */}
                        <div className="flex h-10 items-center gap-2">
                            {publicUrl && game.publicId ? (
                                <>
                                    <span
                                        title={publicUrl}
                                        className="min-w-0 flex-1 truncate select-all rounded-md bg-wafuu-washi-warm px-3 py-2.5 text-sm text-wafuu-sumi"
                                    >
                                        {publicUrl}
                                    </span>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        aria-label={t("games.detail.copyShareLinkButton")}
                                        onClick={() => void copyRecordText("link", publicUrl)}
                                        className="px-3 text-wafuu-sumi"
                                    >
                                        {t("common.copyButton")}
                                    </Button>
                                    <Button
                                        asChild
                                        variant="outline"
                                        className="px-3 text-wafuu-sumi"
                                    >
                                        <Link
                                            to="/public/games/$publicId"
                                            params={{ publicId: game.publicId }}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >
                                            {t("games.detail.openShareLinkButton")}
                                        </Link>
                                    </Button>
                                </>
                            ) : (
                                <p className="text-xs text-wafuu-sumi-light">
                                    {t("games.detail.shareLinkHint")}
                                </p>
                            )}
                        </div>
                    </Section>

                    <Section className="gap-2 p-4 page-fill:min-h-0 page-fill:flex-1">
                        <div className="relative flex items-center gap-2">
                            <h2 className={cn(SECTION_TITLE_CLASS, "mr-auto shrink-0")}>
                                {t("games.detail.kifLabel")}
                            </h2>
                            {/* 狭い幅では見出しとボタンで埋まるので、行の下に重ねて出す。 */}
                            <div className="max-sm:pointer-events-none max-sm:absolute max-sm:right-0 max-sm:-bottom-3 max-sm:z-10">
                                <CopyFeedback
                                    outcome={copyOutcome?.target === "kif" ? copyOutcome : null}
                                />
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                disabled={kifText === null}
                                aria-label={t("match.kifCopy.copyButton")}
                                onClick={() => {
                                    if (kifText !== null) void copyRecordText("kif", kifText);
                                }}
                                className="px-3 text-wafuu-sumi"
                            >
                                {t("common.copyButton")}
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                aria-expanded={isKifOpen}
                                aria-controls="game-kif-text"
                                onClick={() => setIsKifOpen(!isKifOpen)}
                                className="min-w-24 px-2 text-wafuu-sumi page-fill:hidden"
                            >
                                {/* 開閉で文言の幅が変わっても、左のコピーのボタンを動かさない。 */}
                                <span className="grid justify-items-center">
                                    <span
                                        aria-hidden={isKifOpen}
                                        className={cn(
                                            "col-start-1 row-start-1",
                                            isKifOpen && "invisible",
                                        )}
                                    >
                                        {t("games.detail.showKifButton")}
                                    </span>
                                    <span
                                        aria-hidden={!isKifOpen}
                                        className={cn(
                                            "col-start-1 row-start-1",
                                            !isKifOpen && "invisible",
                                        )}
                                    >
                                        {t("common.closeButton")}
                                    </span>
                                </span>
                            </Button>
                        </div>
                        <pre
                            id="game-kif-text"
                            className={cn(
                                "overflow-auto overscroll-contain rounded-md bg-wafuu-washi-warm p-4 text-xs text-wafuu-sumi",
                                // 高さの足りない画面では、開いてもボタンが動かず送らずに読めるよう、公開設定の面に重ねる。
                                "absolute inset-x-0 top-0 bottom-20 z-20 border border-border shadow-popover",
                                "page-fill:static page-fill:block page-fill:h-auto page-fill:min-h-0 page-fill:flex-1 page-fill:border-0 page-fill:shadow-none",
                                !isKifOpen && "hidden",
                            )}
                        >
                            {kifText ?? t("games.detail.generatingKifMessage")}
                        </pre>
                    </Section>
                </div>
            </PageContainer>
        </>
    );
}
