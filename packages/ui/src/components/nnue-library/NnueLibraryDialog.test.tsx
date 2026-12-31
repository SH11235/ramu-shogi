import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NnueLibraryDialog } from "./NnueLibraryDialog";

vi.mock("./NnueLibrary", () => ({
    NnueLibrary: ({
        heading,
        onBusyChange,
        openNotice,
        processingNotice,
        footerAction,
    }: {
        heading: React.ReactNode;
        onBusyChange: (busy: boolean) => void;
        openNotice?: { text: string };
        processingNotice?: string;
        footerAction: React.ReactNode;
    }) => {
        return (
            <>
                {heading}
                <button type="button" onClick={() => onBusyChange(true)}>
                    追加を始める
                </button>
                <p>{openNotice?.text}</p>
                <p>{processingNotice}</p>
                {footerAction}
            </>
        );
    },
}));

afterEach(cleanup);

describe("NnueLibraryDialog", () => {
    it("開いた理由を一覧へ渡し、追加や削除が進む間だけ閉じられない", () => {
        const onOpenChange = vi.fn();
        render(
            <NnueLibraryDialog open openReason="missing-analysis" onOpenChange={onOpenChange} />,
        );
        expect(screen.getByText("解析に使う AI がまだダウンロードされていません。")).toBeDefined();
        expect(screen.getByText("処理が終わると閉じられます")).toBeDefined();
        const close = () =>
            screen
                .getAllByRole("button", { name: "閉じる" })
                .find((button) => button.textContent === "閉じる") as HTMLButtonElement;

        fireEvent.click(screen.getByRole("button", { name: "追加を始める" }));
        expect(close().disabled).toBe(true);
        fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
        expect(onOpenChange).not.toHaveBeenCalled();
    });

    it("何も進んでいなければ、下の「閉じる」で閉じる", () => {
        const onOpenChange = vi.fn();
        render(<NnueLibraryDialog open onOpenChange={onOpenChange} />);
        const [close] = screen
            .getAllByRole("button", { name: "閉じる" })
            .filter((button) => button.textContent === "閉じる");
        fireEvent.click(close);
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });
});
