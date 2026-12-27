import { useEffect, useEffectEvent, useState } from "react";
import type { BookViewer } from "../viewer/context";

export interface AnalysisSwitch {
    /** 読んでいる。どの局面へ移っても、続けてその局面を読む。 */
    reading: boolean;
    /** 読めずに止まった。やり直すボタンは、次の手の欄に出ている。 */
    failed: boolean;
    start(): void;
    stop(): void;
    fail(): void;
    /** 「検討する」「止める」。 */
    toggle(): void;
}

/**
 * 検討を読むか止めるか。次の手の欄とキーの両方が使うので、`BookViewer` に 1 つだけ置く。
 * 止まったものは、利用者がもう一度押すまで始めない。
 */
export function useAnalysisSwitch(
    { view, actions }: Pick<BookViewer, "view" | "actions">,
    exporting: boolean,
): AnalysisSwitch {
    const [wanted, setWanted] = useState(false);
    const [failed, setFailed] = useState(false);
    const [seen, setSeen] = useState(view);
    if (seen !== view) {
        setSeen(view);
        if (view.panel !== "analyze") {
            setWanted(false);
            setFailed(false);
        }
    }
    if (exporting && wanted) setWanted(false);
    const reading = wanted && !exporting && view.panel === "analyze";

    const stop = () => setWanted(false);
    const start = () => {
        if (view.panel !== "analyze") actions.setPanel("analyze");
        setWanted(true);
        setFailed(false);
    };
    const fail = () => {
        stop();
        setFailed(true);
    };

    const onHidden = useEffectEvent(() => {
        if (document.hidden) stop();
    });
    useEffect(() => {
        const listener = () => onHidden();
        document.addEventListener("visibilitychange", listener);
        return () => document.removeEventListener("visibilitychange", listener);
    }, []);

    return { reading, failed, start, stop, fail, toggle: reading ? stop : start };
}
