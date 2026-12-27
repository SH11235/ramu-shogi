import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react";
import type { BookViewer } from "../viewer/context";

export interface AnalysisSwitch {
    /** 読んでいる。どの局面へ移っても、続けてその局面を読む。 */
    reading: boolean;
    /** 検討の表を出しているか、出したまま足した手の欄を重ねている。 */
    open: boolean;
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
    /** 検討の表から足した手の欄を開いた。閉じたら、検討の表へ戻す。 */
    const [covered, setCovered] = useState(false);
    if (seen !== view) {
        setSeen(view);
        const covers = view.panel === "added" && (covered || seen.panel === "analyze");
        const returns = covered && view.panel === "moves";
        setCovered(covers || returns);
        if (view.panel !== "analyze" && !covers && !returns) {
            setWanted(false);
            setFailed(false);
        }
    }
    const comesBack = useEffectEvent(() => actions.setPanel("analyze"));
    const returning = covered && view.panel === "moves";
    useLayoutEffect(() => {
        if (returning) comesBack();
    }, [returning]);
    if (exporting && wanted) setWanted(false);
    const open = view.panel === "analyze" || covered;
    const reading = wanted && !exporting && open;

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

    return { reading, open, failed, start, stop, fail, toggle: reading ? stop : start };
}
