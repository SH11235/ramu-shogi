import type { BookHandoff } from "@shogi/ui";
import { useNavigate, useRouter } from "@tanstack/react-router";

declare module "@tanstack/react-router" {
    interface HistoryState {
        /** 研究ノートと対局の画面から渡された棋譜。定跡を開くまで残す。 */
        bookHandoff?: BookHandoff;
        /** 定跡を開く前にいた画面と、その履歴の位置。定跡の中で移っても引き継ぐ。 */
        bookOrigin?: { screen: "study" | "play"; index: number };
    }
}

/** 見ている棋譜を定跡の画面で開く。`remember` で、戻ったときに開く所をいまの履歴に書く。 */
export function useOpenInBook(screen: "study" | "play") {
    const navigate = useNavigate();
    const { history } = useRouter();
    return (bookHandoff: BookHandoff, remember: () => void) => {
        // 定跡の画面を読み込む間は、まだ前の画面が出ていて、もう一度押せる。
        if (history.location.state.bookHandoff) return;
        remember();
        // 続けて積むと 1 回の書き込みにまとめられ、いまの履歴が前のまま残る。
        history.flush();
        const { __TSR_index: index } = history.location.state;
        void navigate({
            to: "/book",
            state: { bookHandoff, bookOrigin: { screen, index } },
        });
    };
}
