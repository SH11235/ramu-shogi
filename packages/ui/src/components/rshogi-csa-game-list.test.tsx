import type { RshogiGameSummary } from "@shogi/match-client";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RshogiCsaGameList } from "./rshogi-csa-game-list";

const SAMPLE_GAMES: RshogiGameSummary[] = [
    {
        gameId: "room-1-1234",
        senteName: "alice",
        goteName: "bob",
        startedAtMs: Date.UTC(2026, 3, 28, 12, 34),
        endedAtMs: Date.UTC(2026, 3, 28, 13, 0),
        timeControl: {
            kind: "fischer",
            mainSeconds: 300,
            byoyomiSeconds: 0,
            incrementSeconds: 10,
        },
        result: { kind: "resignation", winner: "sente", endReason: "RESIGN" },
        movesCount: 142,
        source: "kifu",
    },
    {
        gameId: "room-2-9999",
        senteName: "carol",
        goteName: "dave",
        startedAtMs: Date.UTC(2026, 3, 27, 9, 0),
        timeControl: {
            kind: "countdown",
            mainSeconds: 600,
            byoyomiSeconds: 30,
        },
        result: { kind: "draw", endReason: "DRAW_REPETITION" },
        movesCount: 100,
    },
];

const EXTERNAL_GAMES: RshogiGameSummary[] = [
    {
        gameId: "wdoor-20261009000001-0a1b2c3d4e",
        senteName: "RAMU",
        goteName: "SampleEngine",
        source: "wdoor",
        event: "floodgate-300-10F",
        originUrl: "https://wdoor.c.u-tokyo.ac.jp/shogi/x/a.csa",
    },
    {
        gameId: "upload-00112233445566aa",
        senteName: "A",
        goteName: "B",
        source: "upload",
        event: "WCSC36",
    },
    { gameId: "upload-8899aabbccddeeff", senteName: "C", goteName: "D", source: "upload" },
    { gameId: "future-1", senteName: "E", goteName: "F", source: "future-source" },
];

describe("RshogiCsaGameList: 対局場所とイベントタグ", () => {
    it("狭い幅では対局場所と持ち時間を省き、日時・結果・手数の順に出す", () => {
        const { container } = render(
            <RshogiCsaGameList games={[SAMPLE_GAMES[0]]} onSelect={vi.fn()} />,
        );
        const items = [
            ...(container.querySelector("[data-game-id]")?.lastElementChild?.children ?? []),
        ];
        const narrow = items.filter((item) => !item.classList.contains("max-sm:hidden"));
        expect(narrow).toHaveLength(3);
        expect(narrow[0].textContent).toMatch(/^2026-04-2\d \d{2}:\d{2}$/);
        expect(narrow[1].textContent).toContain("aliceの勝ち");
        expect(narrow[2].textContent).toBe("142手");
    });

    it("対局場所を画面上の呼び名で出し、内部値の source は出さない", () => {
        render(
            <RshogiCsaGameList games={[...SAMPLE_GAMES, ...EXTERNAL_GAMES]} onSelect={vi.fn()} />,
        );
        expect(screen.getAllByText("rshogi サーバー")).toHaveLength(1);
        expect(screen.getAllByText("Floodgate")).toHaveLength(1);
        // upload は event があっても「その他」。イベント名はタグ側だけに出す。
        expect(screen.getAllByText("その他")).toHaveLength(2);
        expect(screen.getAllByText("WCSC36")).toHaveLength(1);
        // 未知の source は値をそのまま出す。
        expect(screen.getByText("future-source")).toBeDefined();
        expect(screen.queryByText(/source:/)).toBeNull();
    });

    it("持ち時間 (clock) が無い棋譜でも落ちずに「不明」と出す", () => {
        render(<RshogiCsaGameList games={EXTERNAL_GAMES} onSelect={vi.fn()} />);
        expect(screen.getAllByText("持ち時間: 不明")).toHaveLength(EXTERNAL_GAMES.length);
    });

    it("onSelectEvent があるとタグはボタンになり、押すとイベント名だけを返す", () => {
        const onSelect = vi.fn();
        const onSelectEvent = vi.fn();
        render(
            <RshogiCsaGameList
                games={EXTERNAL_GAMES}
                onSelect={onSelect}
                onSelectEvent={onSelectEvent}
            />,
        );

        const tag = screen.getByRole("button", { name: "イベント「WCSC36」で絞り込む" });
        // キーボードで到達でき、カードのボタンの中に入れ子になっていない。
        tag.focus();
        expect(document.activeElement).toBe(tag);
        expect(tag.parentElement?.closest("button")).toBeNull();

        fireEvent.click(tag);
        expect(onSelectEvent).toHaveBeenCalledWith("WCSC36");
        expect(onSelect).not.toHaveBeenCalled();

        // カード本体は従来どおり単局ページへ進む。
        const row = screen.getByRole("button", { name: /A vs.*B/ });
        if (row) fireEvent.click(row);
        expect(onSelect).toHaveBeenCalledWith("upload-00112233445566aa", row);
    });

    it("Floodgate のイベント名は持ち時間に直してタグに出す", () => {
        render(
            <RshogiCsaGameList games={EXTERNAL_GAMES} onSelect={vi.fn()} onSelectEvent={vi.fn()} />,
        );
        expect(
            screen.getByRole("button", {
                name: "イベント「Floodgate 5分 + 1手10秒加算」で絞り込む",
            }).textContent,
        ).toBe("Floodgate 5分 + 1手10秒加算");
        expect(screen.queryByText("floodgate-300-10F")).toBeNull();
    });

    it("持ち時間が出ているカードでは、Floodgate のイベント名を繰り返さない", () => {
        const withClock: RshogiGameSummary = {
            ...EXTERNAL_GAMES[0],
            timeControl: {
                kind: "fischer",
                mainSeconds: 300,
                byoyomiSeconds: 0,
                incrementSeconds: 10,
            },
        };
        const onSelect = vi.fn();
        const onSelectEvent = vi.fn();
        const { unmount } = render(
            <RshogiCsaGameList
                games={[withClock]}
                onSelect={onSelect}
                onSelectEvent={onSelectEvent}
            />,
        );
        // 画面の文言のまま音声操作で指定できるよう、読み上げ名は表示の文言から始める。
        const tag = screen.getByRole("button", {
            name: "このイベントで絞り込む（Floodgate 5分 + 1手10秒加算）",
        });
        expect(tag.textContent).toBe("このイベントで絞り込む");
        expect(screen.getAllByText(/5分 \+ 1手10秒加算/)).toHaveLength(1);
        fireEvent.click(tag);
        expect(onSelectEvent).toHaveBeenCalledWith("floodgate-300-10F");
        expect(onSelect).not.toHaveBeenCalled();
        unmount();

        // 押せないときは、場所と持ち時間の繰り返しになるだけなのでタグを出さない。
        render(<RshogiCsaGameList games={[withClock]} onSelect={vi.fn()} />);
        expect(screen.queryByText(/イベント:/)).toBeNull();
        expect(screen.getAllByText(/5分 \+ 1手10秒加算/)).toHaveLength(1);
    });

    it("対局場所か持ち時間がイベント名と合わないときは、イベント名をそのまま出す", () => {
        const fischer = {
            kind: "fischer" as const,
            mainSeconds: 300,
            byoyomiSeconds: 0,
            incrementSeconds: 10,
        };
        render(
            <RshogiCsaGameList
                games={[
                    // upload の棋譜は対局場所が「その他」なので、Floodgate の名が伝わらない。
                    { ...EXTERNAL_GAMES[1], event: "floodgate-300-10F", timeControl: fischer },
                    {
                        ...EXTERNAL_GAMES[0],
                        gameId: "other-clock",
                        timeControl: { ...fischer, mainSeconds: 600 },
                    },
                ]}
                onSelect={vi.fn()}
                onSelectEvent={vi.fn()}
            />,
        );
        expect(
            screen.getAllByRole("button", {
                name: "イベント「Floodgate 5分 + 1手10秒加算」で絞り込む",
            }),
        ).toHaveLength(2);
        expect(screen.queryByText("このイベントで絞り込む")).toBeNull();
    });

    it("onSelectEvent が無ければタグは押せないラベルとして出す", () => {
        render(<RshogiCsaGameList games={EXTERNAL_GAMES} onSelect={vi.fn()} />);
        expect(screen.getByText("WCSC36")).toBeDefined();
        expect(screen.queryByRole("button", { name: /で絞り込む/ })).toBeNull();
    });

    it("event の無い棋譜にはタグを出さない", () => {
        render(
            <RshogiCsaGameList
                games={[EXTERNAL_GAMES[2]]}
                onSelect={vi.fn()}
                onSelectEvent={vi.fn()}
            />,
        );
        expect(screen.queryByRole("button", { name: /で絞り込む/ })).toBeNull();
    });
});

describe("RshogiCsaGameList", () => {
    it.each([
        [{ kind: "abort", winner: "sente", endReason: "ILLEGAL" }, "aliceの勝ち (反則)"],
        [{ kind: "abort", winner: "gote", endReason: "ILLEGAL" }, "bobの勝ち (反則)"],
        [{ kind: "draw" }, "引分 (千日手)"],
        [{ kind: "abort" }, "勝敗なし (中断)"],
        [{ kind: "abnormal" }, "勝敗なし (異常終了)"],
    ] as const)("終局の理由と勝者を分けて表示する (%s)", (result, expected) => {
        const { container } = render(
            <RshogiCsaGameList games={[{ ...SAMPLE_GAMES[0], result }]} onSelect={vi.fn()} />,
        );
        expect(container.textContent).toContain(expected);
    });

    it.each([
        ["YaneuraOu_NNUE_HalfKA_LayerStacks", "YaneuraOu_NNUE…の勝ち (投了)"],
        ["水匠十番勝負用調整版", "水匠十番勝負用…の勝ち (投了)"],
        ["Suisho_DL_Engine16", "Suisho_DL_Engi…の勝ち (投了)"],
        ["SampleEngine1234", "SampleEngine1234の勝ち (投了)"],
        // 結合濁点 (か + U+3099) が切れ目に来ても、前の文字と一緒に残す。
        ["Engine123456が調整版", "Engine123456が…の勝ち (投了)"],
    ])("大会タグ付きの行でも勝者名を縮めて終局理由を出す (%s)", (name, expected) => {
        render(
            <RshogiCsaGameList
                games={[
                    {
                        ...SAMPLE_GAMES[0],
                        goteName: name,
                        event: "大会決勝",
                        result: { kind: "resignation", winner: "gote", endReason: "RESIGN" },
                    },
                ]}
                onSelect={vi.fn()}
            />,
        );
        expect(screen.getByText(expected)).toBeDefined();
        expect(screen.getByText("大会決勝")).toBeDefined();
        expect(screen.getByRole("button", { name: /alice vs/ }).textContent).toContain(name);
    });

    it.each(["", "  "])("勝者名が空なら手番の印で勝ちを示し、終局理由は残す (%j)", (name) => {
        const { container } = render(
            <RshogiCsaGameList
                games={[
                    {
                        ...SAMPLE_GAMES[0],
                        goteName: name,
                        result: { kind: "resignation", winner: "gote", endReason: "RESIGN" },
                    },
                ]}
                onSelect={vi.fn()}
            />,
        );
        expect(container.textContent).toContain("☖勝 (投了)");
        expect(container.textContent).not.toContain("の勝ち");
    });

    it.each([
        ["RAMU", "RAMU", "gote", "☖RAMUの勝ち (投了)"],
        ["が", "か\u3099", "sente", "☗がの勝ち (投了)"],
        ["YaneuraOu_NNUE_A版", "YaneuraOu_NNUE_B版", "sente", "☗YaneuraOu_NNUE…の勝ち (投了)"],
        ["YaneuraOu_NNUE_A版", "YaneuraOu_NNUE_B版", "gote", "☖YaneuraOu_NNUE…の勝ち (投了)"],
    ] as const)(
        "縮めた名前が両者で同じなら、勝者の名前に手番の印を添える (%s / %s, %s)",
        (senteName, goteName, winner, expected) => {
            render(
                <RshogiCsaGameList
                    games={[
                        {
                            ...SAMPLE_GAMES[0],
                            senteName,
                            goteName,
                            result: { kind: "resignation", winner, endReason: "RESIGN" },
                        },
                    ]}
                    onSelect={vi.fn()}
                />,
            );
            expect(screen.getByText(expected)).toBeDefined();
        },
    );

    it("見出しの長いエンジン名は「_」の直後を折り返し位置にする", () => {
        const { container } = render(
            <RshogiCsaGameList
                games={[{ ...SAMPLE_GAMES[0], senteName: "Suisho_DL_Engine", goteName: "bob" }]}
                onSelect={vi.fn()}
            />,
        );
        const heading = screen.getByText("Suisho_DL_Engine");
        expect(heading.querySelectorAll("wbr")).toHaveLength(2);
        expect(heading.innerHTML).toContain("Suisho_<wbr>DL_<wbr>Engine");
        expect(container.querySelectorAll("wbr")).toHaveLength(2);
    });

    it("Intl.Segmenter の無い環境でも読み込めて、コードポイントで名前を縮める", async () => {
        const intl = Intl as { Segmenter?: typeof Intl.Segmenter };
        const original = intl.Segmenter;
        delete intl.Segmenter;
        try {
            vi.resetModules();
            // 読み直したモジュールは辞書を持たない別の @shogi/i18n を見るので、日本語の辞書を入れ直す
            const { installSourceTranslatorForTests } = await import("@shogi/i18n/testing");
            installSourceTranslatorForTests();
            const { RshogiCsaGameList: ListWithoutSegmenter } = await import(
                "./rshogi-csa-game-list"
            );
            const { container } = render(
                <ListWithoutSegmenter
                    games={[
                        {
                            ...SAMPLE_GAMES[0],
                            goteName: "YaneuraOu_NNUE_HalfKA_LayerStacks",
                            result: { kind: "resignation", winner: "gote", endReason: "RESIGN" },
                        },
                    ]}
                    onSelect={vi.fn()}
                />,
            );
            expect(container.textContent).toContain("YaneuraOu_NNUE…の勝ち (投了)");
        } finally {
            intl.Segmenter = original;
        }
    });

    it("renders one row per game with sente/gote names and result label", () => {
        render(<RshogiCsaGameList games={SAMPLE_GAMES} onSelect={vi.fn()} />);
        expect(screen.getByRole("button", { name: /alice vs.*bob/ })).toBeDefined();
        expect(screen.getByRole("button", { name: /carol vs.*dave/ })).toBeDefined();
        expect(screen.getByText("aliceの勝ち (投了)")).toBeDefined();
        expect(screen.getByText(/引分/)).toBeDefined();
    });

    it("getGameHref があればカードをリンクにし、修飾キーなしの左クリックだけ onSelect に渡す", () => {
        const onSelect = vi.fn();
        render(
            <RshogiCsaGameList
                games={SAMPLE_GAMES}
                onSelect={onSelect}
                getGameHref={(gameId) => `/rshogi-viewer/${gameId}`}
            />,
        );
        const link = screen.getByRole("link", { name: /alice vs/ });
        expect(link.getAttribute("href")).toBe("/rshogi-viewer/room-1-1234");

        expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
        expect(fireEvent.click(link, { shiftKey: true })).toBe(true);
        expect(fireEvent.click(link, { button: 1 })).toBe(true);
        expect(onSelect).not.toHaveBeenCalled();

        expect(fireEvent.click(link)).toBe(false);
        expect(onSelect).toHaveBeenCalledWith("room-1-1234", link);
    });

    it("リンクのカードにも戻り先のフォーカス用の ref を付ける", () => {
        const ref = vi.fn();
        render(
            <RshogiCsaGameList
                games={SAMPLE_GAMES}
                onSelect={vi.fn()}
                getGameHref={(gameId) => `/rshogi-viewer/${gameId}`}
                returnFocus={{ gameId: "room-1-1234", ref }}
            />,
        );
        expect(ref).toHaveBeenCalledWith(screen.getByRole("link", { name: /alice vs/ }));
    });

    it("invokes onSelect with the gameId when a row is clicked", () => {
        const onSelect = vi.fn();
        render(<RshogiCsaGameList games={SAMPLE_GAMES} onSelect={onSelect} />);
        const button = screen.getByRole("button", { name: /alice vs.*bob/ });
        expect(button).toBeDefined();
        if (button) fireEvent.click(button);
        expect(onSelect).toHaveBeenCalledWith("room-1-1234", expect.any(HTMLButtonElement));
    });

    it("shows empty message when there are no games and not loading", () => {
        render(<RshogiCsaGameList games={[]} onSelect={vi.fn()} emptyMessage="該当なし" />);
        expect(screen.getByText("該当なし")).toBeDefined();
    });

    it("shows load-more button only when hasMore=true and onLoadMore is provided", () => {
        const onLoadMore = vi.fn();
        const { rerender } = render(
            <RshogiCsaGameList
                games={SAMPLE_GAMES}
                onSelect={vi.fn()}
                onLoadMore={onLoadMore}
                hasMore={true}
            />,
        );
        const button = screen.getByText("もっと読み込む");
        fireEvent.click(button);
        expect(onLoadMore).toHaveBeenCalledTimes(1);

        rerender(
            <RshogiCsaGameList
                games={SAMPLE_GAMES}
                onSelect={vi.fn()}
                onLoadMore={onLoadMore}
                hasMore={false}
            />,
        );
        expect(screen.queryByText("もっと読み込む")).toBeNull();
    });
});
