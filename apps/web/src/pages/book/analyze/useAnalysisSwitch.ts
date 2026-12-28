import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react";
import type { BookViewer } from "../viewer/context";

/** 検討を始めるボタンに付ける、利用の記録の名前。止めるときは付けない。 */
export const ANALYZE = { usageAction: "book.analyze" };

export interface AnalysisSwitch {
    /** 読んでいる。どの局面へ移っても、続けてその局面を読む。足した手の欄を重ねている間は休む。 */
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
 * 止まったものは、利用者がもう一度押すまで始めない。書き出しや、止めるボタンを隠す欄で休んだ分だけは、終わったら続ける。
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
    const covers = view.panel === "added" && (covered || seen.panel === "analyze");
    const returning = covered && view.panel === "moves";
    // 欄が替わった描画でも、閉じていると返さない。閉じると、検討の行の順を忘れる。
    const open = view.panel === "analyze" || covers || returning;
    if (seen !== view) {
        setSeen(view);
        setCovered(covers || returning);
        if (!open) {
            setWanted(false);
            setFailed(false);
        }
    }
    const comesBack = useEffectEvent(() => actions.setPanel("analyze"));
    useLayoutEffect(() => {
        if (returning) comesBack();
    }, [returning]);
    const reading = wanted && !exporting && open && !covers;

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
