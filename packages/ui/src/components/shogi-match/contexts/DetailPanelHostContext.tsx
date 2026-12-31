import {
    createContext,
    type ReactElement,
    type ReactNode,
    useContext,
    useEffect,
    useState,
} from "react";
import type { FloatingWindowHost } from "../../floating-window";

interface DetailPanelHostValue {
    /** 評価値グラフの拡大と読み筋を出す場所。無ければ、それぞれの既定の位置に小窓で出す。 */
    host: FloatingWindowHost | null;
    setHost: (host: FloatingWindowHost | null) => void;
}

const DetailPanelHostContext = createContext<DetailPanelHostValue>({
    host: null,
    setHost: () => {},
});

/** 評価値グラフの拡大と読み筋を、盤・持ち駒・手送りを覆わない場所に出すための、場所の受け渡し。 */
export function DetailPanelHostProvider({ children }: { children: ReactNode }): ReactElement {
    const [host, setHost] = useState<FloatingWindowHost | null>(null);
    return (
        <DetailPanelHostContext.Provider value={{ host, setHost }}>
            {children}
        </DetailPanelHostContext.Provider>
    );
}

/** 出す場所。無ければ null */
export function useDetailPanelHost(): FloatingWindowHost | null {
    return useContext(DetailPanelHostContext).host;
}

/** 返り値を ref に渡した要素を、描いている間だけ出す場所にする。 */
export function useProvideDetailPanelHost(
    mode: FloatingWindowHost["mode"],
    covered: HTMLElement | null = null,
): (element: HTMLElement | null) => void {
    const { setHost } = useContext(DetailPanelHostContext);
    const [element, setElement] = useState<HTMLElement | null>(null);
    useEffect(() => {
        if (!element) return;
        setHost({ element, mode, covered });
        return () => setHost(null);
    }, [element, mode, covered, setHost]);
    return setElement;
}
