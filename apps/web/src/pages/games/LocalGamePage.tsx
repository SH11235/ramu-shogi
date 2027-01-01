import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { MobileGameInfo } from "@shogi/ui/components/mobile-game-info";
import { exportGameRecordKif } from "@shogi/ui/components/online-game-state";
import { KifCopyButton } from "@shogi/ui/components/shogi-match/components/KifCopyButton";
import { Button } from "@shogi/ui/primitives/button";
import { PlayRecordReview } from "@shogi/ui/record/review";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useId } from "react";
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
            />
        );
    }
    return <LocalGameDetail key={localId} game={game} playing={inPlay.has(localId)} />;
}

function LocalGameDetail({ game, playing }: { game: LocalGame; playing: boolean }): ReactElement {
    const navigate = useNavigate();
    const { record } = game;
    const statusId = useId();
    const getKif = async () => {
        const kif = await exportKif(game);
        if (kif === null) throw new Error("KIF export failed");
        return kif;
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
    const status = playing ? t("games.local.inPlayLabel") : localGameResult(record);
    const openStudy = () => openStudyFromLocalGame(game);
    const resumeButton = (
        <Button
            type="button"
            className="h-11 px-2"
            disabled={playing}
            aria-describedby={playing ? statusId : undefined}
            onClick={resume}
        >
            {t("match.savedMatch.resumeButton")}
        </Button>
    );
    const facts = (
        <p className="flex flex-1 flex-wrap gap-x-3 text-xs text-wafuu-sumi-light">
            <span>{localGameDate(game)}</span>
            {!unfinished && (
                <span className="font-mono">
                    {t("games.local.moveCount", { count: record.moves.length })}
                </span>
            )}
            <span>{t("games.local.heading")}</span>
        </p>
    );
    const deleteButton = (variant: "ghost" | "outline") => (
        <Button
            type="button"
            variant={variant}
            className="h-11 hover:bg-destructive/10 hover:text-destructive"
            disabled={playing}
            aria-describedby={playing ? statusId : undefined}
            onClick={() => void remove()}
        >
            {t("common.deleteButton")}
        </Button>
    );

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
                                    "truncate text-nowrap text-xl leading-6 min-[1000px]:text-2xl min-[1000px]:leading-9",
                                )}
                                title={title}
                            >
                                {title}
                            </h1>
                            <p
                                id={statusId}
                                className="truncate text-xs text-wafuu-sumi min-[1000px]:text-sm"
                            >
                                {status}
                            </p>
                        </div>
                    }
                    actions={
                        <div className="flex items-start gap-2 *:flex-1">
                            {unfinished && resumeButton}
                            <OpenStudyButton
                                open={openStudy}
                                variant={unfinished ? "outline" : "primary"}
                                className="h-11"
                            />
                        </div>
                    }
                    details={
                        <div className="flex items-center gap-x-3">
                            {facts}
                            <div className="flex items-center gap-1 [&_button]:h-11">
                                <KifCopyButton getKif={getKif} showLabel errorPlacement="above" />
                                {deleteButton("ghost")}
                            </div>
                        </div>
                    }
                    mobileActions={{
                        primary: unfinished ? (
                            <>
                                <div className="grid min-w-0 flex-[1.5] basis-0">
                                    {resumeButton}
                                </div>
                                <OpenStudyButton
                                    open={openStudy}
                                    label={t("app.openStudy.compactLabel")}
                                    size="compact"
                                />
                            </>
                        ) : (
                            <div className="min-w-0 flex-[2] basis-0">
                                <OpenStudyButton open={openStudy} size="footer" className="h-11" />
                            </div>
                        ),
                        info: (
                            <MobileGameInfo
                                footer={
                                    <KifCopyButton
                                        getKif={getKif}
                                        showLabel
                                        errorPlacement="above"
                                        className="!px-0 [&>button]:h-10"
                                    />
                                }
                            >
                                <div className="flex flex-col gap-3">
                                    <div>
                                        <p className="font-semibold text-wafuu-sumi [overflow-wrap:anywhere]">
                                            {title}
                                        </p>
                                        <p className="text-sm text-wafuu-sumi">{status}</p>
                                    </div>
                                    {facts}
                                    {deleteButton("outline")}
                                </div>
                            </MobileGameInfo>
                        ),
                    }}
                />
            </main>
        </>
    );
}
