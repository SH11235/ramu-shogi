import { createContext, type ReactNode, use } from "react";
import { useBookViewer } from "../viewer/context";
import { useOverlay } from "../viewer/useOverlay";

interface SimilarAsk {
    /** いまの局面で、似た局面を探すように頼まれている。 */
    asked: boolean;
    ask(): void;
    close(): void;
    /** いまの局面の探しをやめてある。 */
    stopped: boolean;
    setStopped(stopped: boolean): void;
}

const SimilarAskContext = createContext<SimilarAsk | null>(null);

/** 似た局面のボタンと、探した結果を出す欄をつなぐ。 */
export function SimilarAskProvider({ children }: { children: ReactNode }) {
    const { current, view, failure, similar, setSimilar, actions } = useBookViewer();
    // 候補手の無い局面では、検討の表の下に続くので、検討を始めても閉じない。
    const stays =
        view.panel === "moves" || (view.panel === "analyze" && current.moves.length === 0);
    const request = similar?.at === current.sfen ? similar : null;
    const asked = request?.asked === true && stays;
    const close = () => setSimilar(null);
    // 定跡に無い局面では、閉じても候補手の欄にはならない。読めなくなっている間は、欄が出ていない。
    useOverlay(asked && current.moves.length > 0 && !failure, close);
    return (
        <SimilarAskContext
            value={{
                asked,
                ask() {
                    setSimilar({ at: current.sfen, asked: true, stopped: false });
                    if (!stays) actions.setPanel("moves");
                },
                close,
                stopped: request?.stopped === true,
                setStopped: (stopped) => setSimilar({ at: current.sfen, asked, stopped }),
            }}
        >
            {children}
        </SimilarAskContext>
    );
}

export function useSimilarAsk(): SimilarAsk {
    const ask = use(SimilarAskContext);
    if (!ask) throw new Error("useSimilarAsk must be used inside SimilarAskProvider");
    return ask;
}
