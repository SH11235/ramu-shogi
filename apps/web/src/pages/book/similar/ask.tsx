import { createContext, type ReactNode, use, useState } from "react";
import { useBookViewer } from "../viewer/context";
import { useCloseOnBack } from "../viewer/useOverlay";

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
    const asked = askedAt === current.sfen && view.panel === "moves";
    if (askedAt !== null && askedAt !== current.sfen) setAskedAt(null);
    const close = () => setAskedAt(null);
    // 定跡に無い局面では、閉じても候補手の欄にはならない。
    useCloseOnBack(asked && current.moves.length > 0, close);
    return (
        <SimilarAskContext
            value={{
                asked,
                ask() {
                    setAskedAt(current.sfen);
                    if (view.panel !== "moves") actions.setPanel("moves");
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
