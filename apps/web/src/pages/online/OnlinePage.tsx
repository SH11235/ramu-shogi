import { t } from "@shogi/i18n";
import { useNavigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { parseRoomIdInput } from "./roomIdInput";

export default function OnlinePage(): ReactElement {
    const navigate = useNavigate();
    const [joinInput, setJoinInput] = useState("");
    const parsed = parseRoomIdInput(joinInput);

    function handleJoin(): void {
        if (parsed.kind !== "ok") return;
        void navigate({
            to: "/online/$roomId",
            params: { roomId: parsed.roomId },
            search: { name: undefined, seat: undefined, mode: undefined },
        });
    }

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.online.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer
                width="form"
                className="landscape-phone:grid landscape-phone:max-w-[960px] landscape-phone:grid-cols-2 landscape-phone:gap-x-8 landscape-phone:gap-y-4 landscape-phone:py-4"
            >
                <PageHeading
                    title={t("seo.feature.online.label")}
                    description={t("online.lobby.description")}
                    className="landscape-phone:col-span-full landscape-phone:gap-1"
                />

                <button
                    data-usage-action="online.create_open"
                    type="button"
                    onClick={() => void navigate({ to: "/online/create" })}
                    className="w-full self-start rounded-md bg-primary py-3 text-base font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    {t("online.lobby.createRoomLink")}
                </button>

                <div className="flex items-center gap-3 landscape-phone:hidden">
                    <div className="h-px flex-1 bg-border" />
                    <span className="text-sm text-wafuu-sumi-light">
                        {t("online.lobby.orSeparator")}
                    </span>
                    <div className="h-px flex-1 bg-border" />
                </div>

                <div className="flex flex-col gap-2">
                    <label htmlFor="join-room-id" className="text-sm font-medium text-wafuu-sumi">
                        {t("online.lobby.inviteLabel")}
                    </label>
                    <input
                        id="join-room-id"
                        type="text"
                        value={joinInput}
                        onChange={(e) => setJoinInput(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") handleJoin();
                        }}
                        placeholder={t("online.lobby.invitePlaceholder")}
                        aria-invalid={parsed.kind === "invalid"}
                        aria-describedby="join-room-id-hint"
                        className="flex h-10 min-w-0 rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 w-full"
                    />
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                        <button
                            data-usage-action="online.join_by_id"
                            type="button"
                            onClick={handleJoin}
                            disabled={parsed.kind !== "ok"}
                            aria-describedby={
                                parsed.kind !== "ok" ? "join-room-id-hint" : undefined
                            }
                            className="shrink-0 self-start whitespace-nowrap rounded-md bg-secondary sm:self-auto px-4 py-2 text-sm font-medium text-secondary-foreground shadow-sm hover:bg-secondary/80 disabled:pointer-events-none disabled:opacity-50"
                        >
                            {t("online.lobby.joinButton")}
                        </button>
                        <div
                            id="join-room-id-hint"
                            aria-live="polite"
                            className="grid min-h-8 items-center text-xs"
                        >
                            <p
                                className={`col-start-1 row-start-1 ${
                                    parsed.kind === "invalid"
                                        ? "text-destructive"
                                        : "text-wafuu-sumi-light"
                                } ${parsed.kind === "ok" ? "invisible" : ""}`}
                            >
                                {parsed.kind === "invalid"
                                    ? parsed.message
                                    : t("online.lobby.roomIdHelp")}
                            </p>
                            {parsed.kind === "ok" && (
                                <p className="col-start-1 row-start-1 text-wafuu-sumi-light">
                                    {t("online.lobby.joinConfirmation", { roomId: parsed.roomId })}
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            </PageContainer>
        </>
    );
}
