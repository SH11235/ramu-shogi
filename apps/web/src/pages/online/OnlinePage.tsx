import { Link, useNavigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { parseRoomIdInput } from "./roomIdInput";

const JOIN_HELP =
    "届いた招待リンクをそのまま貼り付けるか、リンクの最後にある英数字 6 文字（例: Ab12Cd）を入れます。";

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
                items={[{ label: "ラム将棋", to: "/" }, { label: "オンライン対局" }]}
                right={<HeaderNav />}
            />
            <PageContainer width="form">
                <PageHeading
                    title="オンライン対局"
                    description="ルームを作ると招待リンクができます。リンクを相手に送ると、同じルームで対局できます。"
                />

                <button
                    data-usage-action="online.create_open"
                    type="button"
                    onClick={() => void navigate({ to: "/online/create" })}
                    className="w-full rounded-lg bg-primary py-3 text-base font-semibold text-primary-foreground shadow hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    ルームを作る
                </button>

                <div className="flex items-center gap-3">
                    <div className="h-px flex-1 bg-border" />
                    <span className="text-sm text-muted-foreground">または</span>
                    <div className="h-px flex-1 bg-border" />
                </div>

                <div className="flex flex-col gap-2">
                    <label htmlFor="join-room-id" className="text-sm font-medium text-foreground">
                        招待リンクまたはルーム ID で参加
                    </label>
                    <div className="flex gap-2">
                        <input
                            id="join-room-id"
                            type="text"
                            value={joinInput}
                            onChange={(e) => setJoinInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") handleJoin();
                            }}
                            placeholder="招待リンクを貼り付け"
                            aria-invalid={parsed.kind === "invalid"}
                            aria-describedby="join-room-id-hint"
                            className="flex h-10 min-w-0 flex-1 rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                        />
                        <button
                            data-usage-action="online.join_by_id"
                            type="button"
                            onClick={handleJoin}
                            disabled={parsed.kind !== "ok"}
                            className="shrink-0 whitespace-nowrap rounded-md bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground shadow-sm hover:bg-secondary/80 disabled:pointer-events-none disabled:opacity-50"
                        >
                            参加する
                        </button>
                    </div>
                    {/* 説明・確認・理由を同じ枠で入れ替える。いちばん長い説明を見えない形で重ねて
                        枠の高さにし、文字を大きくしても入れ替えで下の案内を動かさない */}
                    <div className="grid min-h-8 text-xs">
                        <p aria-hidden="true" className="invisible col-start-1 row-start-1">
                            {JOIN_HELP}
                        </p>
                        <p
                            id="join-room-id-hint"
                            aria-live="polite"
                            className={`col-start-1 row-start-1 ${
                                parsed.kind === "invalid"
                                    ? "text-destructive"
                                    : "text-muted-foreground"
                            }`}
                        >
                            {parsed.kind === "invalid"
                                ? parsed.message
                                : parsed.kind === "ok"
                                  ? `ルーム ${parsed.roomId} に参加します`
                                  : JOIN_HELP}
                        </p>
                    </div>
                </div>
                <p className="border-t border-border pt-4 text-sm text-muted-foreground">
                    ログインして参加した対局は、
                    <Link
                        to="/games"
                        className="font-medium text-wafuu-ai underline underline-offset-2"
                    >
                        マイ棋譜
                    </Link>
                    で見返せます。
                </p>
            </PageContainer>
        </>
    );
}
