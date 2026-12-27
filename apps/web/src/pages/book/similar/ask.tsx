import { createContext, type ReactNode, use, useState } from "react";
import { useBookViewer } from "../viewer/context";
import { useOverlay } from "../viewer/useOverlay";

interface SimilarAsk {
    /** いまの局面で、似た局面を探すように頼まれている。 */
    asked: boolean;
    ask(): void;
    close(): void;
}

const SimilarAskContext = createContext<SimilarAsk | null>(null);

/** 似た局面のボタンと、探した結果を出す欄をつなぐ。別の局面へ移ると、頼みは消える。 */
export function SimilarAskProvider({ children }: { children: ReactNode }) {
    const { current, view, actions } = useBookViewer();
    const [askedAt, setAskedAt] = useState<string | null>(null);
    // 候補手の無い局面では、検討の表の下に続くので、検討を始めても閉じない。
    const stays =
        view.panel === "moves" || (view.panel === "analyze" && current.moves.length === 0);
    const asked = askedAt === current.sfen && stays;
    if (askedAt !== null && askedAt !== current.sfen) setAskedAt(null);
    const close = () => setAskedAt(null);
    // 定跡に無い局面では、閉じても候補手の欄にはならない。
    useOverlay(asked && current.moves.length > 0, close);
    return (
        <SimilarAskContext
            value={{
                asked,
                ask() {
                    setAskedAt(current.sfen);
                    if (!stays) actions.setPanel("moves");
                },
                close,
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
