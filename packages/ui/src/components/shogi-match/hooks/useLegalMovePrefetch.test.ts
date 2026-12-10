import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SideSetting } from "../types";
import { LegalMoveCache } from "../utils/legalMoveCache";
import { useLegalMovePrefetch } from "./useLegalMovePrefetch";
import type { UsePassRightsResult } from "./usePassRights";

type Props = Parameters<typeof useLegalMovePrefetch>[0];

const START_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const humanSides: { sente: SideSetting; gote: SideSetting } = {
    sente: { role: "human" },
    gote: { role: "human" },
};

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

function setup() {
    const pending = new Map<string, ReturnType<typeof deferred<string[]>>>();
    const fetchLegalMoves = vi.fn((_sfen: string, moves: string[]) => {
        const d = deferred<string[]>();
        pending.set(moves.join(" "), d);
        return d.promise;
    });
    const setCanPassLegal = vi.fn();
    const passRights = {
        setCanPassLegal,
        getPassRightsOption: () => ({ passRights: { sente: 1, gote: 1 } }),
    } as unknown as UsePassRightsResult;
    const base: Props = {
        isMatchRunning: true,
        positionReady: true,
        positionTurn: "sente",
        sides: humanSides,
        moves: [],
        legalCache: new LegalMoveCache(),
        passRights,
        startSfen: START_SFEN,
        fetchLegalMoves,
    };
    const view = renderHook((props: Props) => useLegalMovePrefetch(props), {
        initialProps: base,
    });
    return { view, base, pending, setCanPassLegal };
}

describe("useLegalMovePrefetch", () => {
    it("局面に対する合法手が届いたら、パスの可否を反映する", async () => {
        const { pending, setCanPassLegal } = setup();

        await act(async () => {
            pending.get("")?.resolve(["7g7f", "pass"]);
        });

        expect(setCanPassLegal).toHaveBeenCalledExactlyOnceWith(true);
    });

    it("局面が進んだ後に届いた古い局面の結果は反映しない", async () => {
        const { view, base, pending, setCanPassLegal } = setup();

        view.rerender({ ...base, moves: ["7g7f", "3c3d"] });
        await act(async () => {
            pending.get("")?.resolve(["7g7f", "pass"]);
        });
        expect(setCanPassLegal).not.toHaveBeenCalled();

        await act(async () => {
            pending.get("7g7f 3c3d")?.resolve(["2g2f"]);
        });
        expect(setCanPassLegal).toHaveBeenCalledExactlyOnceWith(false);
    });

    it("同じ局面で取得中に再実行されても、キャッシュに入った結果を反映する", async () => {
        const { view, base, pending, setCanPassLegal } = setup();
        const first = pending.get("");

        view.rerender({ ...base, sides: { ...humanSides } });
        await act(async () => {
            first?.resolve(["pass"]);
        });
        expect(setCanPassLegal).not.toHaveBeenCalled();

        view.rerender({ ...base, sides: { ...humanSides } });
        expect(setCanPassLegal).toHaveBeenCalledExactlyOnceWith(true);
    });

    it("対局を終えた後に届いた結果は反映しない", async () => {
        const { view, base, pending, setCanPassLegal } = setup();

        view.rerender({ ...base, isMatchRunning: false });
        await act(async () => {
            pending.get("")?.resolve(["pass"]);
        });

        expect(setCanPassLegal).not.toHaveBeenCalled();
    });
});
