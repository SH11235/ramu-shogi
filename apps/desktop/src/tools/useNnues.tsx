import type { NnueMeta } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui";
import {
    createContext,
    type ReactElement,
    useContext,
    useEffect,
    useEffectEvent,
    useState,
} from "react";
import { useToolsRuntime } from "./client";

export interface NnueList {
    nnues: NnueMeta[];
    /** 一覧を 1 回は読み終えたか。 */
    ready: boolean;
    reload(): void;
}

/** Desktop が管理する評価関数の一覧 (最近使ったものが先)。フォームの入力とは別に持ち、読み直しても入力は消えない。 */
export function useNnues(enabled = true): NnueList {
    const { host } = useToolsRuntime();
    const [state, setState] = useState<{ nnues: NnueMeta[]; ready: boolean }>({
        nnues: [],
        ready: !enabled,
    });
    const [round, setRound] = useState(0);
    useEffect(() => {
        if (!enabled) return;
        // round は、同じ窓口でも読み直すために依存に入れる。
        void round;
        let current = true;
        host.listNnues().then(
            (listed) => {
                if (!current) return;
                const nnues = [...listed].sort(
                    (a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt),
                );
                setState({ nnues, ready: true });
            },
            () => {
                if (current) setState((previous) => ({ ...previous, ready: true }));
            },
        );
        return () => {
            current = false;
        };
    }, [host, enabled, round]);
    return { ...state, reload: () => setRound((value) => value + 1) };
}

/** 評価関数の管理のダイアログを描く関数。アプリの側が、評価関数の保存先を持った部品を渡す。 */
export type NnueLibraryRenderer = (props: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) => ReactElement;

const NnueLibraryContext = createContext<NnueLibraryRenderer | null>(null);

export const NnueLibraryProvider = NnueLibraryContext.Provider;

/**
 * 設定の画面を離れずに評価関数を取り込む入口。評価関数の管理のダイアログを開き、閉じたら一覧を読み直す。
 * ダイアログを渡されていない環境では何も出さない。
 */
export function NnueImportButton({ onClosed }: { onClosed: () => void }): ReactElement | null {
    const renderLibrary = useContext(NnueLibraryContext);
    const [open, setOpen] = useState(false);
    const closed = useEffectEvent(onClosed);
    if (!renderLibrary) return null;
    return (
        <>
            <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
                {t("desktop.toolsEvaluator.importButton")}
            </Button>
            {renderLibrary({
                open,
                onOpenChange: (next) => {
                    setOpen(next);
                    if (!next) closed();
                },
            })}
        </>
    );
}
