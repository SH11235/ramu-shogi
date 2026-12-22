import { getCurrentNode, type PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { exportGameRecordKif } from "@shogi/ui/components/online-game-state";
import { StaticBoardView } from "@shogi/ui/presentation/static-board-view";
import { Button } from "@shogi/ui/primitives/button";
import { playRecordTree } from "@shogi/ui/record/play";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { NotFoundPage } from "../../components/NotFoundPage";
import { OpenStudyButton } from "../../components/OpenStudyButton";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../components/PageHeading";
import { useLocalGames } from "../../hooks/useLocalGames";
import { type LocalGame, requestResume } from "../../lib/localGames";
import { openStudyFromLocalGame } from "../../lib/studyEntry";
import { confirmLocalGameDeletion } from "./deleteLocalGame";
import { localGameDate, localGameResult, localGameTitle } from "./localGameText";

const routeApi = getRouteApi("/games/local/$localId");

const KIF_REASONS = {
    resignation: "resign",
    time_expired: "timeout",
    checkmate: "checkmate",
    win_declaration: "win_declaration",
    repetition: "sennichite",
    perpetual_check: "oute_sennichite",
} as const;

function exportKif({ record, updatedAt }: LocalGame): Promise<string | null> {
    const { result, moves, players, startSfen, startedAt } = record;
    return exportGameRecordKif(
        {
            initialSfen: startSfen,
            moves: moves.map((move) => move.usi),
            result: result && {
                winner: result.winner === null ? null : result.winner === "sente" ? "b" : "w",
                reason: KIF_REASONS[result.reason.kind],
            },
            moveElapsedMs: moves.map((move) => move.elapsedMs ?? 0),
            startedAt: new Date(startedAt).toISOString(),
            finishedAt: result ? new Date(updatedAt).toISOString() : null,
        },
        { b: players.sente, w: players.gote },
    );
}

export default function LocalGamePage(): ReactElement {
    const { localId } = routeApi.useParams();
    const { games, inPlay } = useLocalGames();
    const game = games.find(({ record }) => record.id === localId);
    if (!game) {
        return (
            <NotFoundPage
                title={t("games.local.notFoundHeading")}
                description={null}
                destination={{ to: "/games", label: t("seo.record.games.label") }}
                headerRight={<HeaderNav />}
            />
        );
    }
    return <LocalGameDetail key={localId} game={game} playing={inPlay.has(localId)} />;
}

function LocalGameDetail({ game, playing }: { game: LocalGame; playing: boolean }): ReactElement {
    const navigate = useNavigate();
    const { record } = game;
    const [final, setFinal] = useState<{ position: PositionState; to?: string } | null>(null);
    const [copied, setCopied] = useState<"done" | "failed" | null>(null);

    useEffect(() => {
        let cancelled = false;
        playRecordTree(record).then(
            (tree) => {
                if (cancelled) return;
                const node = getCurrentNode(tree);
                setFinal({ position: node.positionAfter, to: node.usiMove?.slice(2, 4) });
            },
            (error: unknown) => console.error("端末に残した対局を読み込めませんでした", error),
        );
        return () => {
            cancelled = true;
        };
    }, [record]);
    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(null), 5000);
        return () => clearTimeout(timer);
    }, [copied]);

    const copyKif = async () => {
        try {
            const kif = await exportKif(game);
            if (kif === null) throw new Error("KIF export failed");
            await navigator.clipboard.writeText(kif);
            setCopied("done");
        } catch {
            setCopied("failed");
        }
    };
    const resume = () => {
        requestResume(record.id);
        void navigate({ to: "/play" });
    };
    const remove = async () => {
        if (await confirmLocalGameDeletion(game)) await navigate({ to: "/games", replace: true });
    };
    const unfinished = record.result === null;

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
                <div className="grid items-start gap-x-8 gap-y-4 md:grid-cols-2 md:grid-rows-[auto_1fr]">
                    <div className="flex min-w-0 flex-col gap-4">
                        <div className="flex flex-col gap-1 wrap-anywhere">
                            <h1 className={PAGE_TITLE_CLASS}>{localGameTitle(record)}</h1>
                            <p className="text-sm text-wafuu-sumi">
                                {playing ? t("games.local.inPlayLabel") : localGameResult(record)}
                            </p>
                            <p className="flex flex-wrap gap-x-3 text-xs text-wafuu-sumi-light">
                                <span>{localGameDate(game)}</span>
                                {!unfinished && (
                                    <span className="font-mono">
                                        {t("games.local.moveCount", { count: record.moves.length })}
                                    </span>
                                )}
                                <span>{t("games.local.heading")}</span>
                            </p>
                        </div>
                        <div className="flex flex-wrap items-start gap-2">
                            {unfinished && (
                                <Button
                                    type="button"
                                    className="h-11"
                                    disabled={playing}
                                    onClick={resume}
                                >
                                    {t("match.savedMatch.resumeButton")}
                                </Button>
                            )}
                            <OpenStudyButton
                                open={() => openStudyFromLocalGame(game)}
                                variant={unfinished ? "outline" : "primary"}
                                className="h-11"
                            />
                        </div>
                    </div>
                    <section
                        aria-label={t("games.local.boardLabel")}
                        className="w-full max-w-md md:row-span-2"
                    >
                        {final && (
                            <StaticBoardView
                                position={final.position}
                                lastMove={{ to: final.to }}
                                flipBoard={
                                    record.sides.gote.role === "human" &&
                                    record.sides.sente.role !== "human"
                                }
                                fit={{ minCellSize: 20, maxCellSize: 44, viewportInset: 32 }}
                                handSize="auto"
                                hideEmptyHandPieces
                                className="w-full"
                            />
                        )}
                    </section>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            onClick={() => void copyKif()}
                        >
                            {t("match.kifCopy.copyButton")}
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            className="h-11 hover:bg-destructive/10 hover:text-destructive"
                            disabled={playing}
                            aria-describedby={playing ? "local-game-delete-state" : undefined}
                            onClick={() => void remove()}
                        >
                            {t("common.deleteButton")}
                        </Button>
                        {playing && (
                            <span
                                id="local-game-delete-state"
                                className="text-xs text-wafuu-sumi-light"
                            >
                                {t("games.local.inPlayLabel")}
                            </span>
                        )}
                        <span
                            role={copied === "failed" ? "alert" : "status"}
                            className={cn(
                                "text-xs",
                                copied === "failed" ? "text-destructive" : "text-wafuu-sumi-light",
                            )}
                        >
                            {copied &&
                                t(
                                    copied === "done"
                                        ? "games.detail.kifCopied"
                                        : "games.detail.kifCopyError",
                                )}
                        </span>
                    </div>
                </div>
            </PageContainer>
        </>
    );
}
