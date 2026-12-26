import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createTestBook } from "../book-test-support";
import { boardPart, correct, draftFrom } from "./reading";
import { usePosition } from "./usePosition";

it("ignores late matches when the board changes and preserves manual choices", async () => {
    const { book } = createTestBook({});
    const first = correct(draftFrom(), 4, "k");
    const second = correct(first, 76, "K");
    const start = `${boardPart(second)} w 2P`;
    let finish: (values: string[]) => void = () => {};
    const pending = new Promise<string[]>((resolve) => {
        finish = resolve;
    });
    const lookup = vi.fn().mockReturnValueOnce(pending).mockResolvedValue([start]);
    book.withBoard = lookup;
    const hook = renderHook((d) => usePosition(book, d), { initialProps: first });
    hook.rerender(second);
    expect(lookup.mock.calls[0][1].aborted).toBe(true);
    await waitFor(() => expect(hook.result.current.line?.start).toBe(start));
    await act(async () => finish([`${boardPart(first)} b -`]));
    expect(hook.result.current.known).toBe(true);
    hook.rerender({ ...second, manual: { turn: "sente" } });
    expect(hook.result.current.known).toBe(false);
    expect(hook.result.current.line?.startPly).toBe(0);
    expect(lookup).toHaveBeenCalledTimes(2);
    hook.unmount();
    expect(lookup.mock.calls[1][1].aborted).toBe(true);
});
it("distinguishes lookup failures from absent positions and retries", async () => {
    const { book } = createTestBook({});
    book.withBoard = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue([]);
    const draft = draftFrom();
    const hook = renderHook(() => usePosition(book, draft));
    await waitFor(() => expect(hook.result.current.failed).toBe(true));
    act(() => hook.result.current.retry());
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    expect(hook.result.current).toMatchObject({ known: false, failed: false });
    hook.unmount();
});
