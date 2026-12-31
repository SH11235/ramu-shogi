import type { RoomClient, ServerMessage, SnapshotPayload } from "@shogi/match-client";

/** counted は数えられた。rejected はサーバーが拒んだ。lost は切れて、数えられる前に終わった */
export type AnalysisUseAnswer = "counted" | "rejected" | "lost";

interface AnalysisUse {
    client: RoomClient;
    seat: "b" | "w";
    eventId: number;
    ply: number;
    /** 届け出る時点の残り回数 */
    remaining: number;
}

/**
 * AI 解析の使用を届け出て、サーバーの答えを onSettled に 1 度だけ渡す。答えの前に切れたら、つながり直して
 * 届く残り回数で決める。返す関数を呼ぶと、答えを待つのをやめる
 */
export function requestAnalysisUse(
    { client, seat, eventId, ply, remaining }: AnalysisUse,
    onSettled: (answer: AnalysisUseAnswer) => void,
): () => void {
    let interrupted = false;
    const stops: Array<() => void> = [];
    const stop = (): void => {
        for (const unsubscribe of stops.splice(0)) unsubscribe();
    };
    const settle = (answer: AnalysisUseAnswer): void => {
        if (stops.length === 0) return;
        stop();
        onSettled(answer);
    };
    const isCounted = ({ analysisRemaining }: SnapshotPayload): boolean => {
        const left = analysisRemaining?.[seat];
        return typeof left === "number" && left < remaining;
    };

    const clientMsgId = client.consumeAnalysis({ eventId, ply });
    const pingTs = client.ping();
    stops.push(
        client.subscribe((message: ServerMessage) => {
            if (interrupted) {
                if (message.t === "snapshot")
                    settle(isCounted(message.payload) ? "counted" : "lost");
            } else if (message.t === "error") {
                if (message.payload.clientMsgId === clientMsgId) settle("rejected");
            } else if (message.t === "pong" && message.payload.ts === pingTs) {
                // analysis_used は同じ席の別のタブの使用でも届く。拒否は必ず返るので、後に送った ping の
                // 応答まで拒否が無ければ、この届け出が数えられている
                settle("counted");
            }
        }),
        client.subscribeStatus((status) => {
            interrupted = true;
            if (status === "disconnected") settle("lost");
        }),
    );
    return stop;
}
