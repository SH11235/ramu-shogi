import { dragPiece } from "@shogi/ui/components/shogi-match/dnd/drag-test-support";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TsumeBoard } from "./TsumeBoard";
import { parseTsumeProblem } from "./tsumePlay";

const PROBLEM =
    "8k/6n2/7L1/9/9/9/9/9/9 b Rr2b4g4s3n3l18p 1|R*2a 1a1b 2a2b+|2c2a+:1a2a 2c2b+:1a2b R*1b:1a1b/2a2b:1b1c";

const square = (id: string) => {
    const found = document.querySelector(`[data-square="${id}"]`);
    if (!found) throw new Error(`マスが無い: ${id}`);
    return found;
};
const click = (element: Element) => fireEvent.click(element);
/** 相手の応手を待ってから、連打とみなされない間を置く */
const wait = () => {
    act(() => vi.advanceTimersByTime(1000));
    act(() => vi.advanceTimersByTime(600));
};
const rook = () => screen.getByRole("button", { name: /飛 1枚/ });
const button = (name: string) => screen.getByRole("button", { name });

const status = () => screen.getByRole("status").textContent;

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const onTry = vi.fn();
const onMiss = vi.fn();
function renderBoard(problem = PROBLEM) {
    onTry.mockClear();
    onMiss.mockClear();
    const onSolved = vi.fn();
    render(
        <TsumeBoard
            problem={parseTsumeProblem(problem)}
            onMiss={onMiss}
            onTry={onTry}
            onSolved={onSolved}
            changedAtRef={{ current: Number.NEGATIVE_INFINITY }}
            onLeave={() => {}}
            next={() => <button type="button">次</button>}
        />,
    );
    return onSolved;
}

it("正解を指すと受け方が応じ、詰ませると次へ進める", () => {
    const onSolved = renderBoard();
    click(rook());
    click(square("2a"));
    wait();
    click(square("2a"));
    click(square("2b"));
    click(button("成る"));
    expect(onSolved).toHaveBeenCalledOnce();
    expect(onMiss).not.toHaveBeenCalled();
    expect(status()).toContain("詰み");
    expect(button("次")).toBeTruthy();
});

it("駒を掴んで動かしても、押したときと同じ道で解ける", async () => {
    const onSolved = renderBoard();
    await dragPiece(rook(), square("2a"));
    // 受け方が応じるまでは掴めない
    await dragPiece(square("2c"), square("2b"));
    expect(square("2c").querySelector("img")).toBeTruthy();
    wait();
    await dragPiece(square("2a"), square("2b"));
    click(button("成る"));
    expect(onSolved).toHaveBeenCalledOnce();
    expect(onMiss).not.toHaveBeenCalled();
});

it("動かせない所で離しても手を指したことにならず、Shift を押して離すと成る", async () => {
    const onSolved = renderBoard();
    await dragPiece(rook(), square("1a"));
    expect(onTry).not.toHaveBeenCalled();
    await dragPiece(rook(), square("2a"));
    wait();
    await dragPiece(square("2a"), square("2b"), { shiftKey: true });
    expect(onSolved).toHaveBeenCalledOnce();
});

/** 盤の下に見える、操作のボタンと文字 */
const controls = () => ({
    buttons: screen
        .getAllByRole("button")
        .map((found) => found.textContent)
        .filter((text) => text === "1手戻す" || text === "答え"),
    notes: [...document.querySelectorAll("p")].map((note) => note.textContent),
});

it("正解の王手でも詰まない王手でも、指した直後と応手の後に見えるものが変わらない", () => {
    const [right, wrong] = ["2a", "1b"].map((to) => {
        renderBoard();
        click(rook());
        click(square(to));
        const moved = controls();
        wait();
        const replied = controls();
        cleanup();
        return { moved, replied };
    });
    expect(wrong).toEqual(right);
    expect(wrong.replied).toEqual({ buttons: ["1手戻す", "答え"], notes: [] });
});

it("正解の手も「1手戻す」で戻し、別の手を試してから解ける", () => {
    const onSolved = renderBoard();
    click(rook());
    click(square("2a"));
    wait();
    click(button("1手戻す"));
    click(rook());
    click(square("1b"));
    wait();
    click(button("1手戻す"));
    click(rook());
    click(square("2a"));
    wait();
    click(square("2a"));
    click(square("2b"));
    click(button("成る"));
    expect(onSolved).toHaveBeenCalledOnce();
});

it("手を戻したときは、戻った先の受け方の手をもう一度動かさない", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const animate = vi.fn(() => ({ cancel: () => {} }));
    HTMLImageElement.prototype.animate = animate as unknown as Element["animate"];
    renderBoard();
    click(rook());
    click(square("2a"));
    wait();
    click(square("2a"));
    click(square("2b"));
    click(button("成らない"));
    wait();
    expect(animate).toHaveBeenCalled();
    animate.mockClear();
    click(button("1手戻す"));
    expect(square("1b").querySelector("img")?.getAttribute("alt")).toBe("後手の玉");
    expect(animate).not.toHaveBeenCalled();
    Reflect.deleteProperty(HTMLImageElement.prototype, "animate");
});

it("詰まない王手は受け方が逃れ、盤を止めずにそのまま指し続けられる", () => {
    const onSolved = renderBoard();
    click(rook());
    click(square("1b"));
    wait();
    expect(status()).toMatch(/後手/);
    // 駒を選んでも手は戻らず、次の手を指せる
    click(square("2c"));
    expect(square("1b").querySelector("img")?.getAttribute("alt")).toBe("後手の玉");
    click(square("2b"));
    click(button("成る"));
    wait();
    expect(square("2c").querySelector("img")).toBeNull();
    expect(onMiss).toHaveBeenCalledOnce();
    expect(onSolved).not.toHaveBeenCalled();
});

it("外れてから何手指しても、「1手戻す」で外れる前まで戻れる", () => {
    renderBoard();
    click(rook());
    click(square("1b"));
    wait();
    click(square("2c"));
    click(square("2b"));
    click(button("成る"));
    wait();
    click(button("1手戻す"));
    expect(square("2c").querySelector("img")).toBeTruthy();
    expect(square("1b").querySelector("img")?.getAttribute("alt")).toBe("後手の玉");
    click(button("1手戻す"));
    expect(square("1a").querySelector("img")?.getAttribute("alt")).toBe("後手の玉");
    expect(rook().hasAttribute("disabled")).toBe(false);
    expect(screen.queryByRole("button", { name: "1手戻す" })).toBeNull();
});

it("答えを見ても、解いたことにはしない", () => {
    const onSolved = renderBoard();
    wait();
    click(button("答え"));
    for (let i = 0; i < 4; i++) wait();
    expect(status()).toContain("詰み");
    expect(onSolved).not.toHaveBeenCalled();
    click(button("もう一度"));
    expect(rook().hasAttribute("disabled")).toBe(false);
});

it("行き先の印は、王手になるマスだけに出す", () => {
    renderBoard();
    click(rook());
    expect(square("2a").hasAttribute("data-move-shadow")).toBe(true);
    expect(square("5e").hasAttribute("data-move-shadow")).toBe(false);
});

it("掴んだ駒を王手にならないマスで離しても、指さずに理由を出し、次に掴むと消える", async () => {
    const onSolved = renderBoard();
    await dragPiece(rook(), square("5e"));
    expect(square("5e").querySelector("img")).toBeNull();
    expect(onTry).not.toHaveBeenCalled();
    expect(status()).toContain("王手になる手だけ指せます");
    await dragPiece(rook(), square("2a"));
    expect(status()).not.toContain("王手になる手だけ指せます");
    wait();
    await dragPiece(square("2a"), square("2b"), { shiftKey: true });
    expect(onSolved).toHaveBeenCalledOnce();
});

it("王手でない手は指さずに理由を出し、駒を選んだまま次のマスを押せる", () => {
    renderBoard();
    click(rook());
    click(square("5e"));
    expect(status()).toContain("王手になる手だけ指せます");
    expect(square("5e").querySelector("img")).toBeNull();
    expect(onTry).not.toHaveBeenCalled();
    expect(onMiss).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "1手戻す" })).toBeNull();
    click(square("2a"));
    expect(status()).not.toContain("王手になる手だけ指せます");
    expect(onTry).toHaveBeenCalledExactlyOnceWith("move");
});

it("成るかどうかで王手にならないほうを選ぶと、指さずに理由を出す", () => {
    renderBoard("9/8k/6S2/9/9/9/9/9/9 b 2r2b4g3s4n4l18p 1|3c2b+|");
    click(square("3c"));
    click(square("2b"));
    click(button("成らない"));
    expect(status()).toContain("王手になる手だけ指せます");
    expect(square("3c").querySelector("img")).toBeTruthy();
    click(square("2b"));
    click(button("成る"));
    expect(onTry).toHaveBeenCalledExactlyOnceWith("move");
});

it("試すうちに王手が尽きると、詰まないことを知らせ、手を戻せる", () => {
    renderBoard("8k/9/9/9/9/9/9/9/9 b Rr2b4g4s4n4l18p 1|R*1c 1a2a|R*1b:1a1b");
    click(rook());
    click(square("1b"));
    wait();
    expect(status()).toContain("もう王手が続かず、詰みません");
    click(button("1手戻す"));
    expect(status()).not.toContain("もう王手が続かず");
    expect(rook().hasAttribute("disabled")).toBe(false);
});

it("手を戻した直後の連打で、答えを始めない", () => {
    renderBoard();
    click(rook());
    click(square("1b"));
    wait();
    click(button("1手戻す"));
    click(button("答え"));
    expect(rook().hasAttribute("disabled")).toBe(false);
});

it("間違えた後も「答え」を残し、手を戻さなくても答えを見られる", () => {
    renderBoard();
    wait();
    const answer = button("答え");
    click(rook());
    click(square("1b"));
    wait();
    expect(button("答え")).toBe(answer);
    click(answer);
    expect(screen.queryByRole("button", { name: "1手戻す" })).toBeNull();
    for (let i = 0; i < 4; i++) wait();
    expect(status()).toContain("詰み");
    expect(currentStep()).toBe("☗2二飛成");
});

it("受け方が応じるのを待つ間でも、「答え」を押せる", () => {
    renderBoard();
    wait();
    click(rook());
    click(square("1b"));
    click(button("答え"));
    expect(onTry).toHaveBeenLastCalledWith("answer");
    for (let i = 0; i < 4; i++) wait();
    expect(currentStep()).toBe("☗2二飛成");
});

it("「1手戻す」を押すと、フォーカスを「答え」へ移す", () => {
    renderBoard();
    click(rook());
    click(square("1b"));
    wait();
    button("1手戻す").focus();
    click(button("1手戻す"));
    expect(document.activeElement).toBe(button("答え"));
});

it("使い切った持ち駒は、ほかの駒が残る間は場所を残して押せなくする", () => {
    renderBoard("5G1Sk/9/9/9/9/9/9/9/9 b RSr2b3g2s4n4l18p 1|S*1b 1a2b R*2c|R*1i:1a2a/1b1a:2b1a");
    const silver = screen.getByRole("button", { name: /銀 1枚/ });
    click(rook());
    click(square("1i"));
    wait();
    const [usedRook, keptSilver] = silver.parentElement?.children ?? [];
    expect(keptSilver).toBe(silver);
    expect(usedRook.classList.contains("invisible")).toBe(true);
    expect(usedRook.hasAttribute("disabled")).toBe(true);
    click(button("1手戻す"));
    expect(rook()).toBe(usedRook);
});

const step = (name: RegExp) => screen.getByRole("button", { name });
const currentStep = () => document.querySelector('[aria-current="step"]')?.textContent;
const pressKey = (key: string) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key });

it("答えの再生に合わせて手順を出し、押すか左右キーでその局面を出す", () => {
    renderBoard();
    wait();
    expect(screen.queryByRole("list", { name: "手順" })).toBeNull();
    click(button("答え"));
    act(() => vi.advanceTimersByTime(900));
    expect(currentStep()).toBe("☗2一飛");
    for (let i = 0; i < 4; i++) wait();
    expect(currentStep()).toBe("☗2二飛成");

    click(step(/1二玉/));
    expect(square("2b").querySelector("img")).toBeNull();
    expect(status()).not.toContain("詰み");
    pressKey("ArrowLeft");
    pressKey("ArrowLeft");
    pressKey("ArrowLeft");
    expect(currentStep()).toBeUndefined();
    expect(square("2a").querySelector("img")).toBeNull();
    for (let i = 0; i < 4; i++) pressKey("ArrowRight");
    expect(currentStep()).toBe("☗2二飛成");
    expect(status()).toContain("詰み");
});

it("再生の途中で手を押すと、そこで止まる", () => {
    renderBoard();
    wait();
    click(button("答え"));
    act(() => vi.advanceTimersByTime(900));
    click(step(/2一飛/));
    for (let i = 0; i < 4; i++) wait();
    expect(currentStep()).toBe("☗2一飛");
    click(button("もう一度"));
    expect(rook().hasAttribute("disabled")).toBe(false);
});

it("自分で詰ませたあとも、盤にフォーカスを残したまま手順を見返せる", () => {
    const onSolved = renderBoard();
    click(rook());
    click(square("2a"));
    wait();
    click(square("2a"));
    click(square("2b"));
    click(button("成る"));
    (square("5e") as HTMLElement).focus();
    pressKey("ArrowLeft");
    expect(document.activeElement).toBe(square("5e"));
    expect(square("2a").querySelector("img")).toBeTruthy();
    expect(square("2b").querySelector("img")).toBeNull();
    pressKey("ArrowRight");
    expect(status()).toContain("詰み");
    expect(onSolved).toHaveBeenCalledOnce();
});

it("「もう一度」の連打で、答えを始めない", () => {
    renderBoard();
    wait();
    click(button("答え"));
    for (let i = 0; i < 4; i++) wait();
    click(button("もう一度"));
    click(button("答え"));
    expect(rook().hasAttribute("disabled")).toBe(false);
});

it("手順にフォーカスがあるときは、左右キーで盤に出ている手へフォーカスも移す", () => {
    renderBoard();
    wait();
    click(button("答え"));
    for (let i = 0; i < 4; i++) wait();
    step(/2二飛成/).focus();
    pressKey("ArrowLeft");
    expect(document.activeElement).toBe(step(/1二玉/));
    expect(currentStep()).toBe("☖1二玉");
});

it("再生中に右キーで進めても、まだ出ていなかった手へフォーカスを移す", () => {
    renderBoard();
    wait();
    click(button("答え"));
    act(() => vi.advanceTimersByTime(900));
    step(/2一飛/).focus();
    const next = document.querySelectorAll("ol[aria-label='手順'] button")[1] as HTMLElement;
    const focus = vi.spyOn(next, "focus").mockImplementation(() => {
        expect(next.closest("li")?.classList.contains("invisible")).toBe(false);
    });
    pressKey("ArrowRight");
    expect(focus).toHaveBeenCalledOnce();
    expect(currentStep()).toBe("☖1二玉");
});

it("見返したあとに「もう一度」を押すと、フォーカスを「答え」へ移す", () => {
    renderBoard();
    wait();
    click(button("答え"));
    for (let i = 0; i < 4; i++) wait();
    button("もう一度").focus();
    click(button("もう一度"));
    expect(document.activeElement).toBe(button("答え"));
});

it("左キーで問題図まで戻ったことを読み上げる", () => {
    renderBoard();
    wait();
    click(button("答え"));
    for (let i = 0; i < 4; i++) wait();
    expect(status()).not.toContain("開始局面");
    for (let i = 0; i < 3; i++) pressKey("ArrowLeft");
    expect(status()).toBe("開始局面");
});

it("手を付けたことと、間違えた回数と、答えを見たことを伝える", () => {
    renderBoard();
    expect(screen.getByText("駒を動かして、玉を詰ませてください")).toBeTruthy();
    click(rook());
    click(square("1b"));
    expect(screen.queryByText("駒を動かして、玉を詰ませてください")).toBeNull();
    expect(onTry).toHaveBeenCalledExactlyOnceWith("move");
    wait();
    click(button("1手戻す"));
    wait();
    click(button("答え"));
    expect(onTry).toHaveBeenLastCalledWith("answer");
    expect(onMiss).toHaveBeenCalledOnce();
});
