import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { exportGameRecordKif } from "@shogi/ui/components/online-game-state";
import { Button } from "@shogi/ui/primitives/button";
import { PlayRecordReview } from "@shogi/ui/record/review";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useId, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { NotFoundPage } from "../../components/NotFoundPage";
import { OpenStudyButton } from "../../components/OpenStudyButton";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../components/PageHeading";
import { useLocalGames } from "../../hooks/useLocalGames";
import type { LocalGame } from "../../lib/localGames";
import { requestResume } from "../../lib/playHandoff";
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
    const statusId = useId();
    const [copied, setCopied] = useState<"done" | "failed" | null>(null);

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
    const title = localGameTitle(record);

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
            <main>
                <PlayRecordReview
                    record={record}
                    heading={
                        <div className="flex min-w-0 flex-col">
                            <h1
                                className={cn(
                                    PAGE_TITLE_CLASS,
                                    "truncate text-nowrap leading-7 min-[1000px]:leading-9",
                                )}
                                title={title}
                            >
                                {title}
                            </h1>
                            <p id={statusId} className="truncate text-sm text-wafuu-sumi">
                                {playing ? t("games.local.inPlayLabel") : localGameResult(record)}
                            </p>
                        </div>
                    }
                    actions={
                        <div className="flex items-start gap-2 *:flex-1">
                            {unfinished && (
                                <Button
                                    type="button"
                                    className="h-11"
                                    disabled={playing}
                                    aria-describedby={playing ? statusId : undefined}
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
                    }
                    details={
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                            <p className="flex flex-1 flex-wrap gap-x-3 text-xs text-wafuu-sumi-light">
                                <span>{localGameDate(game)}</span>
                                {!unfinished && (
                                    <span className="font-mono">
                                        {t("games.local.moveCount", { count: record.moves.length })}
                                    </span>
                                )}
                                <span>{t("games.local.heading")}</span>
                            </p>
                            <div className="flex items-center gap-1">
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
                                    aria-describedby={playing ? statusId : undefined}
                                    onClick={() => void remove()}
                                >
                                    {t("common.deleteButton")}
                                </Button>
                            </div>
                            <span
                                role={copied === "failed" ? "alert" : "status"}
                                className={cn(
                                    "w-full text-xs empty:hidden",
                                    copied === "failed"
                                        ? "text-destructive"
                                        : "text-wafuu-sumi-light",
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
                    }
                />
            </main>
        </>
    );
}
