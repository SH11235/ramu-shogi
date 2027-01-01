import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { reloadForStaleDeploy } from "../platform/stale-deploy-reload";
import { usageClient } from "../platform/usage";
import { TsumePractice } from "./TsumePractice";
import type { TsumeLength } from "./tsumeLengths";
import { useTsumeProgress } from "./useTsumeProgress";

vi.mock("../platform/stale-deploy-reload", () => ({ reloadForStaleDeploy: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

/** 応答を手元で返せる fetch。止められた取得は、ブラウザと同じく失敗にする */
function stubFetch(): (status: number) => void {
    let respond: (status: number) => void = () => {};
    vi.stubGlobal(
        "fetch",
        (_url: string, { signal }: { signal: AbortSignal }) =>
            new Promise<Response>((resolve, reject) => {
                respond = (status) => resolve(new Response(null, { status }));
                signal.addEventListener("abort", () => reject(signal.reason));
            }),
    );
    return (status) => respond(status);
}

const practice = (
    <TsumePractice
        day={0}
        length={3}
        onLengthChange={() => {}}
        usage={{ place: "home", day: "today" }}
        markOf={() => null}
        onMark={() => {}}
        finished={() => null}
        heading={null}
    />
);

it("問題のファイルが新しい版で消えていれば、画面を読み直す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const respond = stubFetch();
    render(practice);
    respond(404);
    await vi.waitFor(() => expect(reloadForStaleDeploy).toHaveBeenCalledOnce());
});

it("読み込みの途中で画面を離れたら、移った先を読み直さない", async () => {
    vi.mocked(reloadForStaleDeploy).mockClear();
    const respond = stubFetch();
    render(practice).unmount();
    respond(404);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reloadForStaleDeploy).not.toHaveBeenCalled();
});

/** 3 手詰の問題。別の手数にも同じ問題を置く */
const LINE =
    "8k/6n2/7L1/9/9/9/9/9/9 b Rr2b4g4s3n3l18p 1|R*2a 1a1b 2a2b+|2c2a+:1a2a 2c2b+:1a2b R*1b:1a1b/2a2b:1b1c";

function Solver() {
    const [length, setLength] = useState<TsumeLength>(3);
    const { markOf, mark } = useTsumeProgress();
    return (
        <TsumePractice
            day={0}
            length={length}
            onLengthChange={setLength}
            usage={{ place: "home", day: "today" }}
            markOf={(n) => markOf(0, n)}
            onMark={(n, reached) => mark(0, n, reached)}
            finished={() => null}
            heading={null}
        />
    );
}

it("別の問題へ移って戻っても、1 問を 1 回だけ数え、答えを見たことと間違いを引き継ぐ", async () => {
    localStorage.clear();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("fetch", async () => Response.json([[LINE, LINE, LINE]]));
    const track = vi.spyOn(usageClient, "track");
    render(<Solver />);
    const button = (name: string | RegExp) => screen.getByRole("button", { name });
    const rook = () => screen.findByRole("button", { name: /飛 1枚/ });
    const square = (id: string) => document.querySelector(`[data-square="${id}"]`) as Element;
    const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 550)));
    const switchAway = async () => {
        fireEvent.click(button(/^5手詰/));
        fireEvent.click(button(/^3手詰/));
        await pause();
    };

    fireEvent.click(await rook());
    fireEvent.click(square("1b"));
    await pause();
    fireEvent.click(button("1手戻す"));
    await pause();
    fireEvent.click(button("答え"));
    for (let i = 0; i < 2; i++) {
        await switchAway();
        fireEvent.click(await rook());
        fireEvent.click(square("2a"));
        await pause();
        fireEvent.click(square("2a"));
        fireEvent.click(square("2b"));
        fireEvent.click(button("成る"));
    }
    const problem = { place: "home", day: "today", length: "3" };
    expect(track.mock.calls).toEqual([
        ["tsume_start", { ...problem, by: "move" }],
        ["tsume_solved", { ...problem, answer: "seen", misses: 1 }],
    ]);
}, 15_000);

it("手数を選んだ直後は答えを見られ、次へ進む操作の連打では答えを始めない", async () => {
    localStorage.clear();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("fetch", async () => Response.json([[LINE, LINE, LINE]]));
    render(<Solver />);
    const button = (name: string | RegExp) => screen.getByRole("button", { name });
    const answerStarted = () => button("答え").getAttribute("aria-disabled") === "true";
    await screen.findByRole("button", { name: /飛 1枚/ });

    fireEvent.click(button(/^5手詰/));
    fireEvent.click(button("答え"));
    expect(answerStarted()).toBe(true);

    fireEvent.click(await screen.findByRole("button", { name: /^次/ }, { timeout: 4000 }));
    expect(button(/^3手詰/).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("答え"));
    expect(answerStarted()).toBe(false);
}, 10_000);
