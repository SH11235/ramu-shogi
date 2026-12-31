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
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { OpenStudyButton } from "../../components/OpenStudyButton";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { Section } from "../../components/Section";
import { parseApiError } from "../../hooks/useAuthSession";
import { canOpenGameRecordAsStudy, openStudyFromGameRecord } from "../../lib/studyEntry";
import {
    formatGameDateShort,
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

/** 棋譜の本文を欄の中に出す最小の高さ（4 行分）。これより低い残りでは、読める大きさにならない。 */
const MIN_KIF_HEIGHT = 80;

/**
 * 棋譜の面に残った高さと、その面の左上の位置。残りが足りるかは画面の高さだけでなく、名前の長さや言語でも変わる
 * ので、配置した後に測る。
 */
function useKifRoom() {
    const panelRef = useRef<HTMLElement>(null);
    const roomRef = useRef<HTMLDivElement>(null);
    const [room, setRoom] = useState({ height: 0, top: 0, left: 0 });
    useLayoutEffect(() => {
        const [panel, box] = [panelRef.current, roomRef.current];
        if (!panel || !box || typeof ResizeObserver === "undefined") return;
        const measure = (): void => {
            const next = {
                height: box.clientHeight,
                top: panel.offsetTop,
                left: panel.offsetLeft,
            };
            setRoom((current) =>
                current.height === next.height &&
                current.top === next.top &&
                current.left === next.left
                    ? current
                    : next,
            );
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(panel);
        observer.observe(box);
        return () => observer.disconnect();
    }, []);
    return { panelRef, roomRef, ...room };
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
    /** 高さの足りない画面で棋譜の本文を開いているか。足りる画面ではいつも出す。 */
    const [isKifOpen, setIsKifOpen] = useState(false);
    const kifRoom = useKifRoom();
    const showsKifInPlace = kifRoom.height >= MIN_KIF_HEIGHT;
    /** 棋譜の本文を公開設定の面に重ねているか。 */
    const coversVisibility = !showsKifInPlace && isKifOpen;
    const [copyOutcome, setCopyOutcome] = useState<CopyOutcome | null>(null);
    const copyAttempt = useRef(0);

    useEffect(() => {
        if (!copyOutcome) return;
        const timer = window.setTimeout(() => setCopyOutcome(null), 5000);
        return () => window.clearTimeout(timer);
    }, [copyOutcome]);

    const kifText = useGameRecordKif(game);
    const result = formatGameResult(game);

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
            <PageContainer
                fill
                className="pb-4 landscape-phone:gap-2 landscape-phone:pt-2 landscape-phone:pb-2"
            >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">
                        {/* 長い名前は 1 人 1 行までにして省略し、下の操作を画面の外へ押し出さない。 */}
                        <h1
                            className={cn(
                                PAGE_TITLE_CLASS,
                                "flex flex-wrap gap-x-2 landscape-phone:flex-nowrap",
                            )}
                        >
                            {game.participants.map(({ seat, displayNameSnapshot }, index) => (
                                <Fragment key={seat}>
                                    {index > 0 && " "}
                                    <span
                                        title={displayNameSnapshot}
                                        className="min-w-0 max-w-full truncate"
                                    >
                                        {index > 0 && "vs "}
                                        {displayNameSnapshot}
                                    </span>
                                </Fragment>
                            ))}
                        </h1>
                        <p title={result} className="line-clamp-2 text-sm text-wafuu-sumi-light">
                            {result}
                        </p>
                        {/* 低い画面では 1 行にし、入らない出どころを項目ごと省いて、棋譜の高さを残す。 */}
                        <p className="flex flex-wrap gap-x-3 text-xs text-wafuu-sumi-light max-md:[@media(max-height:700px)]:h-4 max-md:[@media(max-height:700px)]:overflow-hidden">
                            <span>
                                {t("games.detail.startedAt", {
                                    date: formatGameDateShort(game.startedAt),
                                })}
                            </span>
                            <span>
                                {t("games.detail.finishedAt", {
                                    date: formatGameDateShort(game.finishedAt),
                                })}
                            </span>
                            <span>{t(SOURCE_LABELS[game.source])}</span>
                        </p>
                    </div>
                    {/* 盤で見直す入口。研究ノートにできない棋譜（パスが多すぎるなど）では出さない。 */}
                    {canOpenGameRecordAsStudy(game) && (
                        <OpenStudyButton
                            open={() => openStudyFromGameRecord(game)}
                            className="whitespace-nowrap"
                        />
                    )}
                </div>

                <div className="relative flex min-h-0 flex-1 flex-col gap-4 max-md:[@media(max-height:700px)]:gap-3 landscape-phone:flex-row landscape-phone:gap-3">
                    <Section
                        inert={coversVisibility}
                        className="gap-2 p-4 max-md:[@media(max-height:700px)]:gap-1.5 max-md:[@media(max-height:700px)]:p-3 landscape-phone:min-w-0 landscape-phone:flex-1 landscape-phone:gap-1.5 landscape-phone:p-3"
                    >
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

                    <Section
                        ref={kifRoom.panelRef}
                        className="min-h-0 min-w-0 flex-1 gap-2 p-4 max-md:[@media(max-height:700px)]:p-3 landscape-phone:p-3"
                    >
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
                            {!showsKifInPlace && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    aria-expanded={isKifOpen}
                                    aria-controls="game-kif-text"
                                    onClick={() => setIsKifOpen(!isKifOpen)}
                                    className="min-w-24 px-2 text-wafuu-sumi"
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
                            )}
                        </div>
                        <div
                            ref={kifRoom.roomRef}
                            className={cn("flex-1", showsKifInPlace && "relative")}
                        >
                            <pre
                                id="game-kif-text"
                                hidden={!showsKifInPlace && !coversVisibility}
                                // 残りの高さが足りない画面では、開いてもボタンが動かず送らずに読めるよう、公開設定の面に重ねる
                                // （面が縦に並ぶときは上の面、横に並ぶときは左の面）。
                                style={
                                    showsKifInPlace
                                        ? undefined
                                        : kifRoom.left > 0
                                          ? {
                                                bottom: 0,
                                                right: `calc(100% - ${kifRoom.left - 12}px)`,
                                            }
                                          : { bottom: `calc(100% - ${kifRoom.top - 8}px)` }
                                }
                                className={cn(
                                    "overflow-auto overscroll-contain rounded-md bg-wafuu-washi-warm px-4 py-2 text-xs text-wafuu-sumi",
                                    showsKifInPlace
                                        ? "absolute inset-0"
                                        : "absolute inset-x-0 top-0 z-20 border border-border shadow-popover",
                                )}
                            >
                                {kifText ?? t("games.detail.generatingKifMessage")}
                            </pre>
                        </div>
                    </Section>
                </div>
            </PageContainer>
        </>
    );
}
